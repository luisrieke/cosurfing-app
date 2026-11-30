import Head from 'expo-router/head';
import { useRouter } from 'expo-router';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { Badge, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { adminGetLocalGuides } from '@/lib/queries';
import { strings } from '@/lib/strings';

export default function AdminGuides() {
  const router = useRouter();
  const { isAdmin, user } = useAuth();
  const a = strings.admin.guides;
  const guides = useQuery(`admin-local-guides:${user?.id}`, adminGetLocalGuides, isAdmin);

  return (
    <AdminShell title={a.title}>
      <Head>
        <title>Local Guides · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{a.hint}</Text>
      {guides.error ? <Notice tone="danger" body={guides.error.message} /> : null}
      {guides.loading && !guides.data ? (
        <Skeleton height={96} />
      ) : (guides.data ?? []).length === 0 ? (
        <Text tone="muted">{a.empty}</Text>
      ) : (
        <AdminList>
          {(guides.data ?? []).map((g) => (
            <AdminRow
              key={g.user_id}
              icon="award"
              title={g.display_name || g.email || g.user_id}
              subtitle={[g.display_name ? g.email : null, a.points(g.points, g.points_pending), a.since(formatDate(g.since))].filter(Boolean).join(' · ')}
              meta={<Badge label={g.manual ? a.manual : a.earned} tone={g.manual ? 'accent' : 'success'} />}
              onPress={() => router.push(`/u/${g.user_id}`)}
            />
          ))}
        </AdminList>
      )}
    </AdminShell>
  );
}
