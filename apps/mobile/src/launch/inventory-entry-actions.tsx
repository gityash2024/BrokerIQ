import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { hasDelegatedAccess, moduleAllowed } from '@brokeriq/shared';
import { Camera, FileText, Plus, Link2 } from 'lucide-react-native';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { Button, IconBtn, Sheet, Txt } from '@/ui';
import { SurveyPhoneAction } from './survey-phone-action';
import { SurveyPhotoAction } from './survey-photo-action';

export function NativeInventoryEntryActions({
  params,
  survey = false,
  compact = false,
}: {
  params?: Record<string, string>;
  survey?: boolean;
  compact?: boolean;
}) {
  const { user } = useAuth();
  const { modules } = useConfig();
  const { c } = useTheme();
  const [captureOpen, setCaptureOpen] = useState(false);
  const role = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const canCreate = !!user && hasDelegatedAccess(user, 'inventory', 'create');
  const canImport = canCreate && moduleAllowed(modules, 'inbox', role) && hasDelegatedAccess(user, 'inbox', 'view', 'create');
  const addProperty = () => router.push({ pathname: '/inventory-edit', params: survey ? { ...params, survey: '1' } : params });
  return (
    <>
      <View accessibilityLabel="Inventory entry actions" style={{ flexDirection: 'row', gap: 8 }}>
        {compact ? (
          <>
            <IconBtn accessibilityLabel={survey ? 'Add survey property' : 'Add property'} disabled={!canCreate} onPress={addProperty}>
              <Plus size={21} color={c.brand} />
            </IconBtn>
            <IconBtn accessibilityLabel="Capture inventory" onPress={() => setCaptureOpen(true)}>
              <Camera size={20} color={c.fg} />
            </IconBtn>
          </>
        ) : (
          <>
            <Button
              title={survey ? 'Add survey property' : 'Add property'}
              disabled={!canCreate}
              icon={<Plus size={18} color="white" />}
              style={{ flex: 1, minHeight: 48 }}
              onPress={addProperty}
            />
            <Button
              title="Capture"
              variant="secondary"
              icon={<Camera size={18} color={c.brand} />}
              style={{ minHeight: 48 }}
              onPress={() => setCaptureOpen(true)}
            />
          </>
        )}
      </View>
      <Sheet open={captureOpen} onClose={() => setCaptureOpen(false)} title={survey ? 'Capture survey property' : 'Capture inventory'}>
        <Button
          title={survey ? 'Scan survey register' : 'Scan property'}
          variant="secondary"
          disabled={!canImport}
          icon={<Camera size={18} color={c.brand} />}
          onPress={() => {
            setCaptureOpen(false);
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
            );
          }}
        />
        {survey && <SurveyPhotoAction allowed={canCreate} sector={params?.sector} customFolderId={params?.customFolderId} />}
        {survey && <SurveyPhoneAction allowed={canCreate} sector={params?.sector} customFolderId={params?.customFolderId} />}
        <Button
          title="Client property links"
          variant="secondary"
          disabled={!hasDelegatedAccess(user, 'inventory', 'view')}
          icon={<Link2 size={18} color={c.brand} />}
          onPress={() => {
            setCaptureOpen(false);
            router.push('/inventory-client-links');
          }}
        />
        {!survey && (
          <Button
            title="PDF Inventory"
            variant="secondary"
            disabled={!hasDelegatedAccess(user, 'inventory', 'view')}
            icon={<FileText size={18} color={c.brand} />}
            onPress={() => {
              setCaptureOpen(false);
              router.push('/pdf-inventory');
            }}
          />
        )}
        {!canImport && (
          <Txt v="caption" color="muted">
            Ask your Broker Admin for inventory create and capture access to use these actions.
          </Txt>
        )}
      </Sheet>
    </>
  );
}
