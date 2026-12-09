import { View, useWindowDimensions } from 'react-native';
import { firmRoleLabel } from '@brokeriq/shared';
import { Avatar, Badge, Txt } from '@/ui';
import { useTheme } from '@/lib/theme';

/** Keep real identity and complete status text inside the card at every font scale. */
export function KycMemberIdentity({
  member,
}: {
  member: { name: string; role: string; avatarUrl?: string; email?: string; phone?: string; kycStatus: string };
}) {
  const { c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const expandedStatus = fontScale > 1.1;
  const label =
    member.kycStatus === 'VERIFIED' ? 'Verified' : member.kycStatus === 'PENDING' ? 'Pending' : member.kycStatus === 'REJECTED' ? 'Rejected' : 'Not Submitted';
  const color = member.kycStatus === 'VERIFIED' ? c.success : member.kycStatus === 'PENDING' ? c.warning : member.kycStatus === 'REJECTED' ? c.danger : c.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
      <Avatar name={member.name} uri={member.avatarUrl} size={36} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Txt v="bodyStrong" translate={false}>
          {member.name}
        </Txt>
        <Txt v="caption" color="muted" translate={false}>
          {member.email || member.phone}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <Badge label={firmRoleLabel(member.role)} color={member.role === 'BROKER_ADMIN' ? c.brand : c.info} />
          <View
            style={{
              flexDirection: 'row',
              alignSelf: expandedStatus ? 'stretch' : 'flex-start',
              maxWidth: '100%',
              borderRadius: 8,
              paddingHorizontal: 7,
              paddingVertical: 3,
              backgroundColor: c.surface2,
            }}
          >
            <Txt v="caption" style={{ color, flexShrink: 1, ...(expandedStatus && { flex: 1 }) }}>
              {label}
            </Txt>
          </View>
        </View>
      </View>
    </View>
  );
}
