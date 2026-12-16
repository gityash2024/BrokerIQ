import { useState } from 'react';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react-native';
import { formatPriceShort, type SaleProject } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { Button, Card, Empty, ErrorView, Header, Input, Loader, Screen, Txt } from '@/ui';

export default function SaleProjects() {
  const { c } = useTheme();
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['public-sale-projects', search.trim()],
    queryFn: () => api<SaleProject[]>('/public/projects?q=' + encodeURIComponent(search.trim()), { auth: false }),
  });
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="New Projects" subtitle="Browse builders and new units" />
      <Input label="Search projects or builders" value={search} onChangeText={setSearch} />
      {query.isPending ? (
        <Loader />
      ) : query.isError ? (
        <ErrorView error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty icon={<Building2 size={26} color={c.brand} />} title="No matching projects" />
      ) : (
        query.data.map((item) => (
          <Card key={item.id} style={{ padding: 14, gap: 6, marginTop: 10 }}>
            <Txt v="bodyStrong">{item.name}</Txt>
            <Txt v="caption" color="muted">
              {item.builder.name} · {item.locality.name}
            </Txt>
            {!!item.minPrice && <Txt>{formatPriceShort(item.minPrice)}</Txt>}
            <Button size="sm" title="View project" variant="secondary" onPress={() => router.push(`/project/${item.slug}`)} />
          </Card>
        ))
      )}
    </Screen>
  );
}
