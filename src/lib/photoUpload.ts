/**
 * Photo pipeline: pick -> resize to 1600px (full, private bucket) and 24px (blurred
 * preview, public bucket) -> upload both -> insert the place_photos row.
 * Admin uploads are published right away. User uploads go to {place}/{user}/… and stay
 * 'pending' until an admin approves them; storage RLS only allows users their own folder.
 * Re-encoding to JPEG drops EXIF data (including GPS) from user photos.
 */
import { ImageManipulator, type ImageManipulatorContext, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Platform } from 'react-native';

import {
  AVATAR_BUCKET,
  CITY_COVER_BUCKET,
  MENU_BUCKET,
  PHOTO_BUCKET,
  PREVIEW_BUCKET,
  TRIP_PHOTO_BUCKET,
  UPLOAD_CACHE_CONTROL,
  WIFI_BUCKET,
} from './storage';
import { requireSupabase } from './supabase';
import { TERMS_VERSION } from './terms';
import type { MenuKind } from './types';

export const FULL_WIDTH = 1600;
export const PREVIEW_WIDTH = 24;
/** Photos on one review; they are pending place_photos, so place_photos_pending_limit() must allow at least this many. */
export const MAX_REVIEW_PHOTOS = 25;
/** Each upload decodes the photo twice in memory, so more in parallel risks a blank tab on iOS. */
export const REVIEW_PHOTO_UPLOADS_IN_PARALLEL = 3;
/** Suggesting a new place; matches the caps in place_suggestions and add_suggestion_photo(). */
export const MAX_SUGGESTION_PHOTOS = 25;
/** How many photos the suggest form nudges people towards. */
export const SUGGESTION_PHOTOS_GOAL = 10;
/** Photos and videos per round on a place page, for anyone; the pending-review cap in place_photos_pending_limit() matches it. */
export const MAX_PLACE_MEDIA_PER_UPLOAD = 200;
/** Matches the place-photos bucket's file_size_limit (20261217142947_place_videos.sql). */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
/** Photos and videos uploading at the same time; a whole shoot goes up several times faster than one by one. */
const UPLOAD_CONCURRENCY = 3;
export const AVATAR_SIZE = 512;
/** Wide enough that small print on a menu stays readable. */
export const MENU_WIDTH = 1800;
export const MAX_MENU_PHOTOS_PER_UPLOAD = 5;
/** City heroes span the full page width on desktop. */
export const CITY_COVER_WIDTH = 2000;
export const CITY_COVER_THUMB_WIDTH = 500;
/** Narrower photos lose too much when cropped into the wide city hero. */
export const CITY_COVER_MIN_WIDTH = 1200;
/** Matches the per-trip cap in trip_photos_before_insert(). */
export const MAX_TRIP_PHOTOS = 30;
export const TRIP_THUMB_WIDTH = 400;

/**
 * `onSelected` fires as soon as the user has picked files, before they are read and converted
 * (which can take seconds on web, especially for HEIC), so callers can show a spinner right away.
 */
export async function pickImage(onSelected?: (count: number) => void): Promise<string | null> {
  const { uris } = await pickImages(1, onSelected);
  return uris[0] ?? null;
}

export interface PickedImages {
  uris: string[];
  /** Photos picked beyond `limit` and dropped; the web file input cannot cap the selection itself. */
  skipped: number;
}

/** `onPrepared` reports how many picked photos are read and converted (web only; native returns them ready). */
export async function pickImages(
  limit: number,
  onSelected?: (count: number) => void,
  onPrepared?: (done: number, total: number) => void,
): Promise<PickedImages> {
  if (Platform.OS === 'web') return pickImagesOnWeb(limit, onSelected, onPrepared);
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('Photo library access was denied.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    exif: false,
  });
  if (result.canceled) return { uris: [], skipped: 0 };
  const uris = result.assets.slice(0, limit).map((a) => a.uri);
  if (uris.length > 0) onSelected?.(uris.length);
  return { uris, skipped: result.assets.length - uris.length };
}

/** Opens the camera on iOS/Android. On web the file picker already offers the camera on phones. */
export async function takePhoto(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Camera access was denied.');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
  if (result.canceled) return null;
  return result.assets[0]?.uri ?? null;
}

/**
 * Own file input instead of expo-image-picker on web: its `image/*` filter hides .heic files on
 * some systems and it rejects files the browser reports without an image MIME type.
 * HEIC/HEIF is converted to JPEG right away, since only Safari can decode it.
 */
function pickImagesOnWeb(
  limit: number,
  onSelected?: (count: number) => void,
  onPrepared?: (done: number, total: number) => void,
): Promise<PickedImages> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,.heic,.heif';
    input.multiple = limit > 1;
    input.style.display = 'none';
    const finish = (files: File[]) => {
      input.remove();
      const all = files.filter((f) => f.type.startsWith('image/') || isHeicFile(f));
      const images = all.slice(0, limit);
      if (images.length > 0) onSelected?.(images.length);
      // One at a time: each full-resolution phone photo is decoded into ~50 MB of pixels.
      (async () => {
        const uris: string[] = [];
        for (const file of images) {
          uris.push(await webImageUri(file));
          onPrepared?.(uris.length, images.length);
        }
        return uris;
      })().then((uris) => resolve({ uris, skipped: all.length - images.length }), reject);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

function isHeicFile(file: File): boolean {
  return /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** Widest size any upload needs (city covers); picked photos are scaled down to it on web. */
const MAX_PICKED_WIDTH = CITY_COVER_WIDTH;

/**
 * Copies the photo into memory, scaled down to MAX_PICKED_WIDTH, and checks the browser can
 * decode it. A picked File is only read from disk when used, and files handed over by the macOS
 * photo library or iCloud can be gone by the time the form is submitted. Full-resolution phone
 * photos kept in memory (thumbnails, resizing on upload) exhaust the tab's memory on iOS, which
 * leaves a blank page.
 */
async function webImageUri(file: File): Promise<string> {
  let image: Blob;
  try {
    if (isHeicFile(file)) {
      // ~3 MB of WebAssembly, so only loaded once someone actually picks a HEIC photo.
      const { heicTo } = await import('heic-to');
      image = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
    } else {
      image = new Blob([await file.arrayBuffer()], { type: file.type });
    }
    image = await downscaleOnWeb(image, MAX_PICKED_WIDTH);
  } catch {
    throw new Error(`"${file.name}" could not be read. Please export it as JPEG and try again.`);
  }
  return URL.createObjectURL(image);
}

/** Decodes through an <img>, like expo-image-manipulator, so EXIF orientation is applied the same way. */
async function downscaleOnWeb(image: Blob, maxWidth: number): Promise<Blob> {
  const url = URL.createObjectURL(image);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth <= maxWidth) return image;
    const canvas = document.createElement('canvas');
    canvas.width = maxWidth;
    canvas.height = Math.max(1, Math.round((img.naturalHeight * maxWidth) / img.naturalWidth));
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return image;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const scaled = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      return scaled ?? image;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function revokeBlobUrl(uri: string): void {
  if (Platform.OS === 'web' && uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}

/** Frees a photo returned by pickImage(s) once it is no longer shown or uploaded. */
export function releasePickedImage(uri: string): void {
  revokeBlobUrl(uri);
}

/**
 * On web every step allocates canvases and blobs that stay alive until released, so a few
 * uploads in a row would otherwise pile up hundreds of MB.
 */
async function renderJpeg(context: ImageManipulatorContext, compress: number): Promise<ArrayBuffer> {
  try {
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress });
      try {
        return await readBytes(saved.uri);
      } finally {
        revokeBlobUrl(saved.uri);
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

function resizeToJpeg(uri: string, width: number, compress: number): Promise<ArrayBuffer> {
  return renderJpeg(ImageManipulator.manipulate(uri).resize({ width }), compress);
}

async function imageSize(uri: string): Promise<{ width: number; height: number }> {
  const context = ImageManipulator.manipulate(uri);
  try {
    const image = await context.renderAsync();
    const size = { width: image.width, height: image.height };
    image.release();
    return size;
  } finally {
    context.release();
  }
}

/** Base64 JPEG of a screenshot for reading, at most `maxSide` px on its longest side. Nothing is uploaded to storage. */
export async function screenshotJpegBase64(uri: string, maxSide: number): Promise<string> {
  const { width, height } = await imageSize(uri);
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const context = ImageManipulator.manipulate(uri);
  if (scale < 1) context.resize({ width: Math.round(width * scale) });
  try {
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
      revokeBlobUrl(saved.uri);
      if (!saved.base64) throw new Error('The screenshot could not be read.');
      return saved.base64.replace(/^data:[^,]*,/, '');
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

async function readBytes(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return res.arrayBuffer();
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface UploadedPhoto {
  id: string;
  full_path: string;
  preview_path: string;
  sort_order: number;
}

export interface UploadAsUser {
  /** Uploading user; the photo is stored in their folder and waits for review. */
  userId: string;
  /** When the user accepted the Terms (usage rights for the photo). */
  rightsAcceptedAt: string;
}

export async function uploadPlacePhoto(
  placeId: string,
  sourceUri: string,
  sortOrder: number,
  asUser?: UploadAsUser,
): Promise<UploadedPhoto> {
  const sb = requireSupabase();
  const [fullBytes, previewBytes] = await Promise.all([
    resizeToJpeg(sourceUri, FULL_WIDTH, 0.82),
    resizeToJpeg(sourceUri, PREVIEW_WIDTH, 0.6),
  ]);
  const path = asUser ? `${placeId}/${asUser.userId}/${randomId()}.jpg` : `${placeId}/${randomId()}.jpg`;

  const full = await sb.storage.from(PHOTO_BUCKET).upload(path, fullBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (full.error) throw new Error(full.error.message);
  const preview = await sb.storage.from(PREVIEW_BUCKET).upload(path, previewBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (preview.error) {
    await sb.storage.from(PHOTO_BUCKET).remove([path]);
    throw new Error(preview.error.message);
  }

  const row: Record<string, unknown> = { place_id: placeId, full_path: path, preview_path: path, sort_order: sortOrder };
  if (asUser) {
    row.uploaded_by = asUser.userId;
    row.status = 'pending';
    row.rights_accepted_at = asUser.rightsAcceptedAt;
    row.terms_version = TERMS_VERSION;
  }
  const { data, error } = await sb.from('place_photos').insert(row).select('id, full_path, preview_path, sort_order').single();
  if (error) {
    await Promise.all([sb.storage.from(PHOTO_BUCKET).remove([path]), sb.storage.from(PREVIEW_BUCKET).remove([path])]);
    throw new Error(error.message);
  }
  return data as UploadedPhoto;
}

/**
 * Photo of a suggestion that waits for review: suggestions/{user}/{suggestion}/… in the photo and
 * preview buckets, attached to the place when an admin publishes it.
 */
export async function uploadSuggestionPhoto(suggestionId: string, userId: string, sourceUri: string): Promise<void> {
  const sb = requireSupabase();
  const [fullBytes, previewBytes] = await Promise.all([
    resizeToJpeg(sourceUri, FULL_WIDTH, 0.82),
    resizeToJpeg(sourceUri, PREVIEW_WIDTH, 0.6),
  ]);
  const path = `suggestions/${userId}/${suggestionId}/${randomId()}.jpg`;
  const remove = () => Promise.all([sb.storage.from(PHOTO_BUCKET).remove([path]), sb.storage.from(PREVIEW_BUCKET).remove([path])]);

  const full = await sb.storage.from(PHOTO_BUCKET).upload(path, fullBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (full.error) throw new Error(full.error.message);
  const preview = await sb.storage.from(PREVIEW_BUCKET).upload(path, previewBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (preview.error) {
    await remove();
    throw new Error(preview.error.message);
  }
  const { error } = await sb.rpc('add_suggestion_photo', { p_suggestion: suggestionId, p_path: path, p_terms_version: TERMS_VERSION });
  if (error) {
    await remove();
    throw new Error(error.message);
  }
}

/**
 * Menu / price-list or opening hours photo for a suggestion that is still pending: place-menus under
 * suggestions/{user}/{suggestion}/…, attached as a place_menus row when the place is published.
 */
export async function uploadSuggestionMenu(suggestionId: string, userId: string, sourceUri: string, kind: MenuKind = 'menu'): Promise<void> {
  const sb = requireSupabase();
  const bytes = await resizeToJpeg(sourceUri, MENU_WIDTH, 0.85);
  const path = `suggestions/${userId}/${suggestionId}/${randomId()}.jpg`;
  const upload = await sb.storage.from(MENU_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  const { error } = await sb.rpc('add_suggestion_menu', { p_suggestion: suggestionId, p_path: path, p_terms_version: TERMS_VERSION, p_kind: kind });
  if (error) {
    await sb.storage.from(MENU_BUCKET).remove([path]);
    throw new Error(error.message);
  }
}

/** Center-crops to a square, uploads to avatars/{user}/… and returns the storage path. */
export async function uploadAvatar(userId: string, sourceUri: string): Promise<string> {
  const sb = requireSupabase();
  const original = await imageSize(sourceUri);
  const side = Math.min(original.width, original.height);
  const bytes = await renderJpeg(
    ImageManipulator.manipulate(sourceUri)
      .crop({ originX: (original.width - side) / 2, originY: (original.height - side) / 2, width: side, height: side })
      .resize({ width: Math.min(side, AVATAR_SIZE) }),
    0.85,
  );
  const path = `${userId}/${randomId()}.jpg`;
  const { error } = await sb.storage.from(AVATAR_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export class MenuLimitError extends Error {
  constructor() {
    super('menu_limit_reached');
    this.name = 'MenuLimitError';
  }
}

/** Uploads a menu or opening hours photo to place-menus/{place}/{user}/… and inserts the place_menus row; live right away. */
export async function uploadPlaceMenu(placeId: string, userId: string, sourceUri: string, kind: MenuKind = 'menu'): Promise<void> {
  const sb = requireSupabase();
  const bytes = await resizeToJpeg(sourceUri, MENU_WIDTH, 0.85);
  const path = `${placeId}/${userId}/${randomId()}.jpg`;
  const upload = await sb.storage.from(MENU_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  const { error } = await sb.from('place_menus').insert({
    place_id: placeId,
    user_id: userId,
    path,
    kind,
    rights_accepted_at: new Date().toISOString(),
    terms_version: TERMS_VERSION,
  });
  if (error) {
    await sb.storage.from(MENU_BUCKET).remove([path]);
    if (error.message.includes('menu_limit_reached')) throw new MenuLimitError();
    throw new Error(error.message);
  }
}

export async function deletePlaceMenu(menu: { id: string; path: string }): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('place_menus').delete().eq('id', menu.id);
  if (error) throw new Error(error.message);
  await sb.storage.from(MENU_BUCKET).remove([menu.path]);
}

export class WifiNoteLimitError extends Error {
  constructor() {
    super('wifi_note_limit_reached');
    this.name = 'WifiNoteLimitError';
  }
}

/** Uploads the optional photo to place-wifi/{place}/{user}/… and inserts the place_wifi_notes row; live right away. */
export async function createWifiNote(
  placeId: string,
  userId: string,
  input: { body: string | null; photoUri: string | null },
): Promise<void> {
  const sb = requireSupabase();
  let path: string | null = null;
  if (input.photoUri) {
    const bytes = await resizeToJpeg(input.photoUri, MENU_WIDTH, 0.85);
    path = `${placeId}/${userId}/${randomId()}.jpg`;
    const upload = await sb.storage.from(WIFI_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
    if (upload.error) throw new Error(upload.error.message);
  }
  const { error } = await sb.from('place_wifi_notes').insert({
    place_id: placeId,
    user_id: userId,
    body: input.body,
    photo_path: path,
    rights_accepted_at: new Date().toISOString(),
    terms_version: TERMS_VERSION,
  });
  if (error) {
    if (path) await sb.storage.from(WIFI_BUCKET).remove([path]);
    if (error.message.includes('wifi_note_limit_reached')) throw new WifiNoteLimitError();
    throw new Error(error.message);
  }
}

export async function deleteWifiNote(note: { id: string; photo_path: string | null }): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('place_wifi_notes').delete().eq('id', note.id);
  if (error) throw new Error(error.message);
  if (note.photo_path) await sb.storage.from(WIFI_BUCKET).remove([note.photo_path]);
}

export class CityCoverLimitError extends Error {
  constructor() {
    super('city_cover_limit_reached');
    this.name = 'CityCoverLimitError';
  }
}

export class CityCoverShapeError extends Error {
  constructor(readonly reason: 'portrait' | 'too_small') {
    super(`city_cover_${reason}`);
    this.name = 'CityCoverShapeError';
  }
}

export interface CityCoverSubmission {
  id: string;
  full_path: string;
  thumb_path: string;
}

/** Uploads a cover suggestion to city-covers/{city}/{user}/… and inserts a pending city_cover_submissions row. */
export async function uploadCityCover(cityId: string, userId: string, sourceUri: string): Promise<CityCoverSubmission> {
  const sb = requireSupabase();
  const original = await imageSize(sourceUri);
  if (original.height >= original.width) throw new CityCoverShapeError('portrait');
  if (original.width < CITY_COVER_MIN_WIDTH) throw new CityCoverShapeError('too_small');

  const [fullBytes, thumbBytes] = await Promise.all([
    resizeToJpeg(sourceUri, Math.min(original.width, CITY_COVER_WIDTH), 0.82),
    resizeToJpeg(sourceUri, CITY_COVER_THUMB_WIDTH, 0.75),
  ]);
  const base = `${cityId}/${userId}/${randomId()}`;
  const fullPath = `${base}.jpg`;
  const thumbPath = `${base}-thumb.jpg`;
  const bucket = sb.storage.from(CITY_COVER_BUCKET);

  const full = await bucket.upload(fullPath, fullBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (full.error) throw new Error(full.error.message);
  const thumb = await bucket.upload(thumbPath, thumbBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (thumb.error) {
    await bucket.remove([fullPath]);
    throw new Error(thumb.error.message);
  }

  const { data, error } = await sb
    .from('city_cover_submissions')
    .insert({
      city_id: cityId,
      uploaded_by: userId,
      full_path: fullPath,
      thumb_path: thumbPath,
      rights_accepted_at: new Date().toISOString(),
      terms_version: TERMS_VERSION,
    })
    .select('id, full_path, thumb_path')
    .single();
  if (error) {
    await bucket.remove([fullPath, thumbPath]);
    if (error.message.includes('city_cover_limit_reached')) throw new CityCoverLimitError();
    throw new Error(error.message);
  }
  return data as CityCoverSubmission;
}

export class TripPhotoLimitError extends Error {
  constructor() {
    super('trip_photo_limit_reached');
    this.name = 'TripPhotoLimitError';
  }
}

/** Uploads to trip-photos/{user}/{trip}/… (full size plus a thumbnail) and inserts the trip_photos row; live right away. */
export async function uploadTripPhoto(tripId: string, userId: string, sourceUri: string): Promise<void> {
  const sb = requireSupabase();
  const [fullBytes, thumbBytes] = await Promise.all([
    resizeToJpeg(sourceUri, FULL_WIDTH, 0.82),
    resizeToJpeg(sourceUri, TRIP_THUMB_WIDTH, 0.75),
  ]);
  const base = `${userId}/${tripId}/${randomId()}`;
  const path = `${base}.jpg`;
  const thumbPath = `${base}-thumb.jpg`;
  const bucket = sb.storage.from(TRIP_PHOTO_BUCKET);

  const full = await bucket.upload(path, fullBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (full.error) throw new Error(full.error.message);
  const thumb = await bucket.upload(thumbPath, thumbBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (thumb.error) {
    await bucket.remove([path]);
    throw new Error(thumb.error.message);
  }
  const { error } = await sb.from('trip_photos').insert({
    trip_id: tripId,
    user_id: userId,
    path,
    thumb_path: thumbPath,
    rights_accepted_at: new Date().toISOString(),
    terms_version: TERMS_VERSION,
  });
  if (error) {
    await bucket.remove([path, thumbPath]);
    if (error.message.includes('trip_photo_limit_reached')) throw new TripPhotoLimitError();
    throw new Error(error.message);
  }
}

export async function deleteTripPhoto(photo: { id: string; path: string; thumb_path: string }): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('trip_photos').delete().eq('id', photo.id);
  if (error) throw new Error(error.message);
  await sb.storage.from(TRIP_PHOTO_BUCKET).remove([photo.path, photo.thumb_path]);
}

/** Deleting a trip cascades to its trip_photos rows but not to the storage files. */
export async function deleteTripPhotoFiles(photos: { path: string; thumb_path: string }[]): Promise<void> {
  if (photos.length === 0) return;
  await requireSupabase()
    .storage.from(TRIP_PHOTO_BUCKET)
    .remove(photos.flatMap((p) => [p.path, p.thumb_path]));
}

export async function deleteAvatar(path: string): Promise<void> {
  await requireSupabase().storage.from(AVATAR_BUCKET).remove([path]);
}

export async function deletePlacePhoto(photo: { id: string; full_path: string; preview_path: string; video_path?: string | null }): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('place_photos').delete().eq('id', photo.id);
  if (error) throw new Error(error.message);
  await Promise.all([
    sb.storage.from(PHOTO_BUCKET).remove(photo.video_path ? [photo.full_path, photo.video_path] : [photo.full_path]),
    sb.storage.from(PREVIEW_BUCKET).remove([photo.preview_path]),
  ]);
}

// ---------------------------------------------------------------------------
// Bulk photos and videos for everyone; members' uploads wait for review
// ---------------------------------------------------------------------------

/**
 * A picked photo or video, not read or converted yet. Converting happens one at a time during the
 * upload, so a shoot of a hundred photos never sits in memory at once.
 */
export interface MediaItem {
  kind: 'image' | 'video';
  name: string;
  /** Bytes, when the picker knows it. */
  size: number | null;
  /** Web: the picked or dropped file. */
  file?: File;
  /** Native: a local file URI. */
  uri?: string;
  mimeType?: string;
}

export interface PickedMedia {
  items: MediaItem[];
  /** Picked beyond the limit and dropped. */
  skipped: number;
  /** Not a photo or a video, or a video over MAX_VIDEO_BYTES. */
  rejected: string[];
}

const VIDEO_EXTENSIONS: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm' };

function extensionOf(name: string): string {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
}

function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || extensionOf(file.name) in VIDEO_EXTENSIONS;
}

/** Sorts web files (picked or dropped) into photos and videos, capped at `limit`. */
export function mediaFromFiles(files: File[], limit: number, videos: boolean): PickedMedia {
  const items: MediaItem[] = [];
  const rejected: string[] = [];
  for (const file of files) {
    if (videos && isVideoFile(file)) {
      if (file.size > MAX_VIDEO_BYTES) rejected.push(file.name);
      else items.push({ kind: 'video', name: file.name, size: file.size, file, mimeType: file.type || undefined });
    } else if (file.type.startsWith('image/') || isHeicFile(file)) {
      items.push({ kind: 'image', name: file.name, size: file.size, file });
    } else {
      rejected.push(file.name);
    }
  }
  return { items: items.slice(0, limit), skipped: Math.max(0, items.length - limit), rejected };
}

/** Opens the photo library (and, with `videos`, lets people pick videos as well). */
export async function pickMedia(limit: number, videos: boolean): Promise<PickedMedia> {
  if (Platform.OS === 'web') {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = videos ? 'image/*,.heic,.heif,video/*,.mov,.mp4,.m4v,.webm' : 'image/*,.heic,.heif';
      input.multiple = true;
      input.style.display = 'none';
      const finish = (files: File[]) => {
        input.remove();
        resolve(mediaFromFiles(files, limit, videos));
      };
      input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
      input.addEventListener('cancel', () => finish([]));
      document.body.appendChild(input);
      input.click();
    });
  }
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('Photo library access was denied.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: videos ? ['images', 'videos'] : ['images'],
    quality: 1,
    allowsMultipleSelection: true,
    selectionLimit: limit,
    exif: false,
    // iOS re-encodes picked videos to 1080p H.264: smaller uploads that play in every browser.
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
  });
  if (result.canceled) return { items: [], skipped: 0, rejected: [] };
  const items: MediaItem[] = [];
  const rejected: string[] = [];
  for (const a of result.assets) {
    const name = a.fileName ?? a.uri.split('/').pop() ?? 'file';
    if (a.type === 'video') {
      if (a.fileSize != null && a.fileSize > MAX_VIDEO_BYTES) rejected.push(name);
      else items.push({ kind: 'video', name, size: a.fileSize ?? null, uri: a.uri, mimeType: a.mimeType });
    } else {
      items.push({ kind: 'image', name, size: a.fileSize ?? null, uri: a.uri });
    }
  }
  return { items: items.slice(0, limit), skipped: Math.max(0, items.length - limit), rejected };
}

/** Draws a frame about half a second in; iPhone HEVC videos that the browser cannot decode get a plain poster. */
async function videoPosterOnWeb(file: File): Promise<string> {
  const src = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const canvas = document.createElement('canvas');
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 15000);
      video.addEventListener('loadeddata', () => {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
      });
      video.addEventListener('seeked', () => {
        clearTimeout(timer);
        resolve();
      });
      video.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('decode'));
      });
      video.src = src;
    });
    const width = Math.min(video.videoWidth || FULL_WIDTH, FULL_WIDTH);
    canvas.width = width;
    canvas.height = Math.max(1, Math.round(((video.videoHeight || 900) * width) / (video.videoWidth || FULL_WIDTH)));
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  } catch {
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#1f2a24';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(src);
  }
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('Could not create a preview for this video.');
    return URL.createObjectURL(blob);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function uploadPlaceVideo(placeId: string, item: MediaItem, sortOrder: number, asUser: UploadAsUser): Promise<void> {
  const sb = requireSupabase();
  const posterUri = item.file ? await videoPosterOnWeb(item.file) : (await VideoThumbnails.getThumbnailAsync(item.uri!, { time: 500, quality: 0.9 })).uri;
  let fullBytes: ArrayBuffer;
  let previewBytes: ArrayBuffer;
  try {
    [fullBytes, previewBytes] = await Promise.all([resizeToJpeg(posterUri, FULL_WIDTH, 0.82), resizeToJpeg(posterUri, PREVIEW_WIDTH, 0.6)]);
  } finally {
    revokeBlobUrl(posterUri);
  }

  let ext = extensionOf(item.name);
  if (!(ext in VIDEO_EXTENSIONS)) ext = item.mimeType === 'video/quicktime' ? 'mov' : item.mimeType === 'video/webm' ? 'webm' : 'mp4';
  const contentType = item.mimeType && item.mimeType.startsWith('video/') ? item.mimeType : VIDEO_EXTENSIONS[ext]!;
  const base = `${placeId}/${asUser.userId}/${randomId()}`;
  const posterPath = `${base}.jpg`;
  const videoPath = `${base}.${ext}`;
  const body: Blob | ArrayBuffer = item.file ?? (await readBytes(item.uri!));

  const photos = sb.storage.from(PHOTO_BUCKET);
  const video = await photos.upload(videoPath, body, { contentType, cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  if (video.error) throw new Error(video.error.message);
  const poster = await photos.upload(posterPath, fullBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  const preview = poster.error
    ? poster
    : await sb.storage.from(PREVIEW_BUCKET).upload(posterPath, previewBytes, { contentType: 'image/jpeg', cacheControl: UPLOAD_CACHE_CONTROL, upsert: false });
  const cleanUp = () => Promise.all([photos.remove([videoPath, posterPath]), sb.storage.from(PREVIEW_BUCKET).remove([posterPath])]);
  if (preview.error) {
    await cleanUp();
    throw new Error(preview.error.message);
  }

  const { error } = await sb.from('place_photos').insert({
    place_id: placeId,
    full_path: posterPath,
    preview_path: posterPath,
    video_path: videoPath,
    sort_order: sortOrder,
    uploaded_by: asUser.userId,
    status: 'pending',
    rights_accepted_at: asUser.rightsAcceptedAt,
    terms_version: TERMS_VERSION,
  });
  if (error) {
    await cleanUp();
    throw new Error(error.message);
  }
}

async function uploadMediaItem(placeId: string, item: MediaItem, sortOrder: number, asUser: UploadAsUser): Promise<void> {
  if (item.kind === 'video') return uploadPlaceVideo(placeId, item, sortOrder, asUser);
  const uri = item.file ? await webImageUri(item.file) : item.uri!;
  try {
    await uploadPlacePhoto(placeId, uri, sortOrder, asUser);
  } finally {
    revokeBlobUrl(uri);
  }
}

export interface MediaUploadResult {
  done: number;
  failed: { name: string; message: string }[];
}

/**
 * Uploads a batch a few at a time. A file that fails is reported and skipped instead of stopping
 * the batch, so one broken file does not cost the other 99.
 */
export async function uploadPlaceMedia(
  placeId: string,
  items: MediaItem[],
  asUser: UploadAsUser,
  onProgress?: (finished: number, total: number) => void,
): Promise<MediaUploadResult> {
  const result: MediaUploadResult = { done: 0, failed: [] };
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index]!;
      try {
        await uploadMediaItem(placeId, item, 1000 + index, asUser);
        result.done += 1;
      } catch (e) {
        result.failed.push({ name: item.name, message: e instanceof Error ? e.message : String(e) });
      }
      finished += 1;
      onProgress?.(finished, items.length);
    }
  };
  onProgress?.(0, items.length);
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, items.length) }, worker));
  return result;
}
