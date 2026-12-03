import { View } from 'react-native';
import { router } from 'expo-router';
import { hasDelegatedAccess, moduleAllowed } from '@brokeriq/shared';
import { Camera, FileText, Plus } from 'lucide-react-native';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/ui';
import { SurveyPhoneAction } from './survey-phone-action';
import { SurveyPhotoAction } from './survey-photo-action';

export function NativeInventoryEntryActions({ params, survey = false }: { params?: Record<string, string>; survey?: boolean }) {
  const { user } = useAuth();
  const { modules } = useConfig();
  const { c, isDark } = useTheme();
  const role = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const canCreate = !!user && hasDelegatedAccess(user, 'inventory', 'create');
  const canImport = canCreate && moduleAllowed(modules, 'inbox', role) && hasDelegatedAccess(user, 'inbox', 'view', 'create');
  return (
    <View
      accessibilityLabel="Inventory entry actions"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        paddingVertical: 12,
        borderRadius: 0,
        backgroundColor: c.surface,
        borderWidth: 0,
        borderColor: c.line,
        shadowColor: '#0f172a',
        shadowOpacity: 0,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        elevation: 0,
      }}
    >
      <Button
        title={survey ? 'Add survey property' : 'Add property'}
        disabled={!canCreate}
        icon={<Plus size={17} color="white" />}
        style={{ flexGrow: 1, flexBasis: survey ? 140 : 0, minHeight: survey ? 48 : 76, borderRadius: 10, paddingHorizontal: 8, flexDirection: survey ? 'row' : 'column', gap: 4 }}
        onPress={() => router.push({ pathname: '/inventory-edit', params: survey ? { ...params, survey: '1' } : params })}
      />
      <Button
        title={survey ? 'Scan survey register' : 'Scan property'}
        variant="secondary"
        disabled={!canImport}
        icon={<Camera size={17} color={c.brand} />}
        style={{ flexGrow: 1, flexBasis: survey ? 140 : 0, minHeight: survey ? 48 : 76, borderRadius: 10, paddingHorizontal: 8, flexDirection: survey ? 'row' : 'column', gap: 4 }}
        onPress={() =>
          router.push(
            survey
              ? {
                  pathname: '/scanner',
                  params: {
                    target: 'SURVEY',
                    ...(params?.sector ? { sector: params.sector } : {}),
                    ...(params?.customFolderId ? { customFolderId: params.customFolderId } : {}),
                  },
                }
              : '/scanner?target=INVENTORY',
          )
        }
      />
      {survey && <SurveyPhotoAction allowed={canCreate} sector={params?.sector} customFolderId={params?.customFolderId} />}
      {survey && <SurveyPhoneAction allowed={canCreate} sector={params?.sector} customFolderId={params?.customFolderId} />}
      {!survey && (
        <Button
          title="PDF Inventory"
          variant="secondary"
          disabled={!hasDelegatedAccess(user, 'inventory', 'view')}
          icon={<FileText size={17} color={c.brand} />}
          style={{ flexGrow: 1, flexBasis: survey ? 140 : 0, minHeight: survey ? 48 : 76, borderRadius: 10, paddingHorizontal: 8, flexDirection: survey ? 'row' : 'column', gap: 4 }}
          onPress={() => router.push('/pdf-inventory')}
        />
      )}
      {!canImport && (
        <Txt v="caption" color="muted" style={{ width: '100%' }}>
          Ask your Broker Admin for inventory create and capture access to use these actions.
        </Txt>
      )}
    </View>
  );
}
