/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CELL_COLUMNS,
  CELL_ROWS,
  cellAreaKm2,
  cellsBounds,
  cellsOfPoints,
  clearingRadiusStops,
  cellOf,
  cellXY,
  fogGeoJson,
  fogPolygons,
  formatPercent,
  pointsGeoJson,
  scratchStats,
  signedArea,
  traceRings,
} from './scratchMap.ts';

const cell = (lat: number, lng: number) => cellOf(lat, lng);
/** A cell by grid position; neighbours differ by 1 in x or y (0.2° apart). */
const grid = (x: number, y: number) => y * CELL_COLUMNS + x;
const round = (ring: number[][]) => ring.map(([a, b]) => [Math.round(a! * 1000) / 1000, Math.round(b! * 1000) / 1000]);

describe('cells', () => {
  it('matches public.scratch_cell', () => {
    assert.equal(cellOf(-90, -180), 0);
    assert.equal(cellOf(52.52, 13.4), 712 * 1800 + 967); // Berlin
    assert.equal(cellOf(90, 180), 899 * 1800 + 1799);
    assert.deepEqual(cellXY(cellOf(-33.9, 151.2)), { x: 1656, y: 280 }); // Sydney
  });

  it('cells shrink towards the poles and add up to the Earth', () => {
    assert.ok(cellAreaKm2(cell(0.5, 0)) > cellAreaKm2(cell(60.5, 0)));
    let total = 0;
    for (let c = 0; c < CELL_COLUMNS * CELL_ROWS; c++) total += cellAreaKm2(c);
    assert.ok(Math.abs(total - 510_065_622) / 510_065_622 < 0.001);
  });
});

describe('scratchStats', () => {
  it('counts every cell once and ignores bad ids', () => {
    const berlin = cell(52.5, 13.4);
    const stats = scratchStats([berlin, berlin, -1, 1e9]);
    assert.equal(stats.cells, 1);
    // 0.2° × 0.2° at 52.5° N: about 22 × 13.5 km.
    assert.ok(stats.km2 > 280 && stats.km2 < 320);
    assert.ok(stats.percent > 0.00018 && stats.percent < 0.00022);
  });

  it('is zero without cells', () => {
    assert.deepEqual(scratchStats([]), { cells: 0, km2: 0, percent: 0 });
  });
});

describe('formatPercent', () => {
  it('keeps small shares readable', () => {
    assert.equal(formatPercent(0), '0%');
    assert.equal(formatPercent(0.005312), '0.0053%');
    assert.equal(formatPercent(0.42), '0.42%');
    assert.equal(formatPercent(0.4), '0.4%');
    assert.equal(formatPercent(3.14), '3.1%');
    assert.equal(formatPercent(27.6), '28%');
  });
});

describe('fog', () => {
  it('cuts one hole for one cell', () => {
    const polys = fogPolygons([cell(52.5, 13.4)]);
    assert.equal(polys.length, 1);
    assert.equal(polys[0]!.holes.length, 1);
    const hole = polys[0]!.holes[0]!;
    assert.equal(hole.length, 5);
    assert.deepEqual(hole[0], hole[4]);
    assert.ok(signedArea(hole.slice(0, -1)) < 0, 'holes run clockwise');
    assert.ok(signedArea(polys[0]!.outer.slice(0, -1)) > 0, 'the world runs counter-clockwise');
  });

  it('merges neighbouring cells into one hole', () => {
    const cells = [grid(1000, 700), grid(1001, 700), grid(1000, 701)];
    const holes = fogPolygons(cells)[0]!.holes;
    assert.equal(holes.length, 1);
    assert.equal(holes[0]!.length, 7); // an L-shape has 6 corners
  });

  it('keeps cells that only touch at a corner apart', () => {
    const rings = traceRings([grid(1000, 500), grid(1001, 501)]);
    assert.equal(rings.length, 2);
    assert.ok(rings.every((r) => r.clockwise && r.ring.length === 4));
  });

  it('leaves an undiscovered enclave as fog inside a discovered ring', () => {
    const cells: number[] = [];
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) if (dx !== 1 || dy !== 1) cells.push(grid(1000 + dx, 500 + dy));
    const polys = fogPolygons(cells);
    assert.equal(polys.length, 2);
    assert.equal(polys[0]!.holes.length, 1);
    assert.equal(polys[1]!.holes.length, 0);
    // The enclave is cell (1001, 501): 20.2–20.4° E, 10.2–10.4° N.
    assert.deepEqual(round(polys[1]!.outer.slice(0, -1)).sort(), [
      [20.2, 10.2],
      [20.2, 10.4],
      [20.4, 10.2],
      [20.4, 10.4],
    ].sort());
  });

  it('puts a discovered island inside an enclave into the enclave', () => {
    const cells: number[] = [];
    for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) {
      const ring = dx === 0 || dx === 4 || dy === 0 || dy === 4;
      if (ring || (dx === 2 && dy === 2)) cells.push(grid(1000 + dx, 500 + dy));
    }
    const polys = fogPolygons(cells);
    assert.equal(polys.length, 2);
    assert.equal(polys[0]!.holes.length, 1);
    assert.equal(polys[1]!.holes.length, 1);
  });

  it('builds a MultiPolygon', () => {
    const geo = fogGeoJson([cell(1, 1)]);
    assert.equal(geo.geometry.type, 'MultiPolygon');
    assert.equal(geo.geometry.coordinates.length, 1);
    assert.equal(geo.geometry.coordinates[0]!.length, 2);
  });

  it('frames the discovered cells', () => {
    assert.equal(cellsBounds([]), null);
    const b = cellsBounds([grid(1000, 500), grid(1002, 503)])!;
    assert.deepEqual(round([[b.west, b.south], [b.east, b.north]]), [
      [20, 10],
      [20.6, 10.8],
    ]);
  });
});

describe('points', () => {
  it('counts each cell once', () => {
    const cells = cellsOfPoints([
      { lat: 52.52, lng: 13.4 },
      { lat: 52.53, lng: 13.41 }, // same 0.2° cell
      { lat: 48.14, lng: 11.58 },
      { lat: Number.NaN, lng: 1 },
    ]);
    assert.deepEqual(cells, [cellOf(48.14, 11.58), cellOf(52.52, 13.4)].sort((a, b) => a - b));
  });

  it('builds GeoJSON points as lng, lat', () => {
    const geo = pointsGeoJson([{ lat: 52.5, lng: 13.4 }]);
    assert.deepEqual(geo.features[0]!.geometry.coordinates, [13.4, 52.5]);
  });

  it('keeps clearings a fixed size on the ground, within the pixel limits', () => {
    const stops = clearingRadiusStops(6000, 50, 16, 900);
    assert.equal(stops.length, 46); // zoom 0..22, value per zoom
    const at = (z: number) => stops[z * 2 + 1]!;
    assert.equal(at(0), 16); // a dot on the world map
    assert.equal(at(22), 900); // capped when zoomed in
    // In between, one zoom level doubles the radius in pixels.
    assert.ok(Math.abs(at(11) / at(10) - 2) < 0.01);
    // 6 km at 50° N on zoom 10: 6000 / (40075017 · cos 50° / 512 / 1024) ≈ 122 px.
    assert.ok(Math.abs(at(10) - 122) < 1);
  });
});
