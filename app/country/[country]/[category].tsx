import { useLocalSearchParams } from 'expo-router';

import { categoryFromSlug } from '@/lib/rankingCategories';

import NotFound from '../../+not-found';
import { CountryPage } from './index';

export default function CountryCategoryRoute() {
  const { category: slug } = useLocalSearchParams<{ category: string }>();
  const category = categoryFromSlug(slug);
  if (!category) return <NotFound />;
  return <CountryPage category={category} />;
}
