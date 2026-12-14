import { useLocalSearchParams } from 'expo-router';

import { categoryFromSlug } from '@/lib/rankingCategories';

import NotFound from '../../+not-found';
import { AreaPage } from './index';

export default function AreaCategoryRoute() {
  const { category: slug } = useLocalSearchParams<{ category: string }>();
  const category = categoryFromSlug(slug);
  if (!category) return <NotFound />;
  return <AreaPage category={category} />;
}
