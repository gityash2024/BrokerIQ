import { canEditAssignedInventory } from '@brokeriq/shared';
import { PropertyGradeEditor } from '@/components/property-grade-editor';
import {
  inventoryAvailabilityDate,
  inventoryCreatedLabel,
  inventoryPossessionLabel,
  inventoryDateLabel,
  clientPropertyShare,
  floorLabel,
  inventoryTitle,
  inventoryPrice,
  readableValue,
  formatINR,
  hasDelegatedAccess,
  type LedgerItem,
} from '@brokeriq/shared';
import { Image } from 'expo-image';
import { View, Pressable, Linking } from 'react-native';
import { router } from 'expo-router';
import {
  Building2,
  Phone,
  Share2,
  ChevronRight,
  BedDouble,
  Layers3,
  Ruler,
  CheckCircle2,
  User,
  Flame,
  AlertTriangle,
  MessageCircle,
  Clock,
  Sparkles,
} from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/ui';
import { toast } from '@/lib/toast';
import { errorMessage } from '@/lib/api';
import { NativeCard } from './screen';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { InventoryHighlights, InventoryMediaThumbnail } from '@/components/inventory-highlights';

export function PropertyCard({
  item,
  selected,
  onSelect,
  compact = false,
}: {
  item: LedgerItem;
  selected?: boolean;
  onSelect?: () => void;
  compact?: boolean;
}) {
  const { c } = useTheme();
  const { user } = useAuth();
  const t = useT();
  const phone = item.contacts?.find((contact) => contact.phone)?.phone ?? item.ownerPhone;

  // Check if inventory is stale (>7 days since update/verification)
  const isStale = (() => {
    if (item.availability !== 'AVAILABLE') return false;
    const dateToCheck = item.updatedAt ? new Date(item.updatedAt) : new Date(item.createdAt);
    const diffDays = (Date.now() - dateToCheck.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays > 7;
  })();

  const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
  const canReviewAvailability = hasDelegatedAccess(user, 'inventory', 'edit') || canEditAssignedInventory(user, item);

  const openProperty = () => (onSelect && selected !== undefined ? onSelect() : router.push(`/inventory/${item.id}` as any));
  const reviewAvailability = () => router.push({ pathname: '/inventory-edit', params: { id: item.id, makeAvailable: '1' } });
  const callContact = () => Linking.openURL(`tel:${phone}`).catch((error) => toast.error(errorMessage(error)));
  const whatsAppContact = () =>
    Linking.openURL(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(clientPropertyShare(item))}`).catch((error) => toast.error(errorMessage(error)));
  const shareProperty = () => router.push(`/inventory/${item.id}?share=1` as any);

  if (compact) {
    const price =
      item.purpose === 'RENT' && item.monthlyRent != null
        ? formatINR(item.monthlyRent)
        : item.totalSalePrice != null
          ? formatINR(item.totalSalePrice)
          : item.ratePerArea != null
            ? `${formatINR(item.ratePerArea)}/${item.rateAreaUnit || 'sq.ft'}`
            : inventoryPrice(item);
    const availability =
      item.availability === 'AVAILABLE'
        ? 'Available'
        : item.availability === 'RENTED'
          ? 'Rented'
          : item.availability === 'SOLD'
            ? 'Sold'
            : 'Check availability';
    const facts = [
      item.bhk ? `${item.bhk} ${item.roomKind || 'BHK'}` : item.roomKind === 'STUDIO' ? 'Studio' : null,
      floorLabel(item.floor),
      item.area != null ? `${item.area} ${item.areaUnit?.replace(/_/g, ' ').toLowerCase() ?? 'sq.ft'}` : null,
      item.furnishing ? readableValue(item.furnishing) : null,
    ].filter(Boolean);
    const source = `${item.sourceType === 'PDF_REGISTER' ? 'Register' : readableValue(item.sourceType)}${item.pageNo ? ` · P.${item.pageNo}` : ''}`;
    const actionStyle = {
      width: 48,
      height: 48,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderRadius: 9,
      backgroundColor: c.surface2,
    };
    return (
      <NativeCard
        style={{
          backgroundColor: c.surface,
          padding: 12,
          gap: 6,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: selected ? c.brand : c.line,
          shadowOpacity: 0,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Property ${item.houseNo ?? item.id}`}
          onLongPress={onSelect}
          onPress={openProperty}
          style={{ flexDirection: 'row', gap: 10, minHeight: 88 }}
        >
          <InventoryMediaThumbnail item={item} width={72} height={88} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt v="caption" color="muted" numberOfLines={1}>
              {[item.purpose || 'PROPERTY', item.sector || 'Locality not recorded', item.propertyCode].filter(Boolean).join(' · ')}
            </Txt>
            <Txt v="title" numberOfLines={1}>
              {inventoryTitle(item)}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <Txt v="h3" style={{ lineHeight: 25, includeFontPadding: true, paddingVertical: 1, maxWidth: '100%' }}>
                {price}
              </Txt>
              {item.purpose === 'RENT' && item.monthlyRent != null ? (
                <Txt v="caption" color="muted">
                  / month
                </Txt>
              ) : null}
              <Txt v="caption" color="fg">
                {availability}
              </Txt>
            </View>
            {!!facts.length && (
              <Txt v="caption" color="muted">
                {facts.join(' · ')}
              </Txt>
            )}
          </View>
          <ChevronRight size={17} color={c.muted} style={{ alignSelf: 'center' }} />
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <InventoryHighlights item={item} style={{ flex: 1 }} />
          <PropertyGradeEditor item={item} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Txt v="caption" color="muted">
            {t(inventoryCreatedLabel(item))} · {t(inventoryPossessionLabel(item))}
          </Txt>
          {item.matchingLeadsCount != null && item.matchingLeadsCount > 0 && (
            <Txt v="caption" color="brand">
              {item.matchingLeadsCount} leads match
            </Txt>
          )}
        </View>
        {isStale && (
          <Pressable
            accessibilityRole="button"
            disabled={!canReviewAvailability}
            onPress={reviewAvailability}
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <Txt v="caption" color="muted">
              Unverified &gt;7d · Review availability
            </Txt>
          </Pressable>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 4 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt v="caption" color="muted" numberOfLines={1}>
              {source}
            </Txt>
            <Txt v="caption" color="muted" numberOfLines={1}>
              {item.assignedTo?.name
                ? `${item.assignedTo.name}${item.assignedTo.role ? ` · ${item.assignedTo.role === 'BROKER_ADMIN' ? 'Admin' : 'Agent'}` : ''}`
                : 'Unassigned'}
            </Txt>
          </View>
          {item.verificationStatus === 'VERIFIED' && <CheckCircle2 size={16} color={c.success} accessibilityLabel="Source reviewed" />}
          {phone ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Call contact" onPress={callContact} style={actionStyle}>
              <Phone size={18} color={c.fg} />
            </Pressable>
          ) : null}
          {cleanPhone ? (
            <Pressable accessibilityRole="button" accessibilityLabel="WhatsApp contact" onPress={whatsAppContact} style={actionStyle}>
              <MessageCircle size={18} color={c.brand} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Share property in CRM Inbox" onPress={shareProperty} style={actionStyle}>
            <Share2 size={18} color={c.brand} />
          </Pressable>
        </View>
      </NativeCard>
    );
  }

  return (
    <NativeCard
      style={{
        borderColor: selected ? c.brand : `${c.line}90`,
        borderRadius: 14,
        backgroundColor: c.surface,
        padding: 12,
        gap: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.04,
        shadowRadius: 4,
        elevation: 0,
      }}
    >
      <Txt v="caption" color="muted">
        {t(inventoryCreatedLabel(item))} · {t(inventoryPossessionLabel(item))}
      </Txt>
      {!!inventoryAvailabilityDate(item) && (
        <Txt v="caption" color="muted">
          Available from: {inventoryDateLabel(inventoryAvailabilityDate(item)!)}
        </Txt>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Property ${item.houseNo ?? item.id}`}
        onLongPress={onSelect}
        onPress={openProperty}
        style={{ gap: 12 }}
      >
        {/* Top Header: Purpose & Sector Kicker + Availability Badge */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, marginRight: 8 }}>
            <View
              style={{
                backgroundColor: item.purpose === 'RENT' ? `${c.brand}20` : '#F59E0B20',
                paddingHorizontal: 8,
                paddingVertical: 3.5,
                borderRadius: 7,
              }}
            >
              <Txt
                v="caption"
                style={{
                  color: item.purpose === 'RENT' ? c.brand : '#F59E0B',
                  fontWeight: '600',
                  fontSize: 10,
                  letterSpacing: 0.5,
                }}
              >
                {item.purpose || 'PROPERTY'}
              </Txt>
            </View>
            <Txt
              v="caption"
              color="muted"
              numberOfLines={1}
              style={{ flex: 1, fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.3 }}
            >
              {[item.sector || 'Locality not recorded', item.propertyCode].filter(Boolean).join(' · ')}
            </Txt>
          </View>

          {/* Availability Pill */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4.5,
              backgroundColor:
                item.availability === 'AVAILABLE'
                  ? `${c.success}18`
                  : item.availability === 'RENTED' || item.availability === 'SOLD'
                    ? '#EF444418'
                    : `${c.line}60`,
              paddingHorizontal: 9,
              paddingVertical: 4,
              borderRadius: 14,
            }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor:
                  item.availability === 'AVAILABLE' ? c.success : item.availability === 'RENTED' || item.availability === 'SOLD' ? '#EF4444' : '#F59E0B',
              }}
            />
            <Txt
              v="caption"
              style={{
                color: c.fg,
                fontWeight: '600',
                fontSize: 11,
              }}
            >
              {item.availability === 'AVAILABLE'
                ? 'Available'
                : item.availability === 'RENTED'
                  ? 'Rented'
                  : item.availability === 'SOLD'
                    ? 'Sold'
                    : 'Check Avail.'}
            </Txt>
          </View>
        </View>

        {/* Pricing Typography & Title */}
        <View style={{ gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
            <Txt
              v="h2"
              style={{
                fontSize: 24,
                lineHeight: 32,
                includeFontPadding: true,
                paddingVertical: 1,
                flexShrink: 1,
                fontWeight: '600',
                letterSpacing: -0.5,
                color: c.fg,
              }}
            >
              {item.purpose === 'RENT' && item.monthlyRent != null
                ? formatINR(item.monthlyRent)
                : item.totalSalePrice != null
                  ? formatINR(item.totalSalePrice)
                  : item.ratePerArea != null
                    ? `${formatINR(item.ratePerArea)}/${item.rateAreaUnit || 'sq.ft'}`
                    : inventoryPrice(item)}
            </Txt>
            {item.purpose === 'RENT' && item.monthlyRent != null && (
              <Txt v="caption" color="muted" style={{ fontWeight: '600' }}>
                / month
              </Txt>
            )}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <Txt
              v="body"
              numberOfLines={1}
              style={{
                fontSize: 15,
                fontWeight: '600',
                color: c.fg,
                flex: 1,
              }}
            >
              {inventoryTitle(item)}
            </Txt>
            <ChevronRight size={16} color={c.muted} />
          </View>
        </View>

        {/* Lead Matches & Stale Inventory Alerts */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {item.matchingLeadsCount != null && item.matchingLeadsCount > 0 && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: '#FF6B0018',
                borderWidth: 1,
                borderColor: '#FF6B0035',
                paddingHorizontal: 9,
                paddingVertical: 4.5,
                borderRadius: 14,
              }}
            >
              <Flame size={13} color="#FF6B00" />
              <Txt v="caption" style={{ color: '#FF6B00', fontWeight: '600', fontSize: 11 }}>
                {item.matchingLeadsCount} Leads Match
              </Txt>
            </View>
          )}

          {isStale && (
            <Pressable
              disabled={!canReviewAvailability}
              onPress={reviewAvailability}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: '#F59E0B18',
                borderWidth: 1,
                borderColor: '#F59E0B35',
                paddingHorizontal: 9,
                paddingVertical: 4.5,
                borderRadius: 14,
              }}
            >
              <Clock size={12} color="#F59E0B" />
              <Txt v="caption" style={{ color: '#F59E0B', fontWeight: '600', fontSize: 11 }}>
                Unverified &gt;7d · Review availability
              </Txt>
            </Pressable>
          )}
        </View>

        {/* Property Photo (if available) */}
        {!!(item.agentCoverPhotoUrl || item.photoUrls?.[0]) && (
          <Image
            source={{ uri: item.agentCoverPhotoUrl || item.photoUrls?.[0] }}
            contentFit="cover"
            style={{ width: '100%', aspectRatio: 2.1, borderRadius: 14 }}
            accessibilityLabel="Property photograph"
          />
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <InventoryHighlights item={item} style={{ flex: 1 }} />
          <PropertyGradeEditor item={item} />
        </View>

        {/* Micro Spec Chips */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {[
            {
              Icon: BedDouble,
              label: item.bhk ? `${item.bhk} ${item.roomKind || 'BHK'}` : item.roomKind === 'STUDIO' ? 'Studio' : null,
            },
            {
              Icon: Layers3,
              label: floorLabel(item.floor),
            },
            {
              Icon: Ruler,
              label: item.area != null ? `${item.area} ${item.areaUnit?.replace(/_/g, ' ').toLowerCase() ?? 'sq.ft'}` : null,
            },
          ]
            .filter((s) => Boolean(s.label))
            .map(({ Icon, label }, index) => (
              <View
                key={index}
                style={{
                  flexDirection: 'row',
                  gap: 5,
                  alignItems: 'center',
                  backgroundColor: c.surface2,
                  paddingHorizontal: 9,
                  paddingVertical: 6,
                  borderRadius: 9,
                }}
              >
                <Icon size={12} color={c.muted} />
                <Txt v="caption" style={{ fontSize: 11.5, fontWeight: '600' }}>
                  {label}
                </Txt>
              </View>
            ))}

          {!!item.furnishing && (
            <View
              style={{
                backgroundColor: c.surface2,
                paddingHorizontal: 9,
                paddingVertical: 6,
                borderRadius: 9,
              }}
            >
              <Txt v="caption" color="muted" style={{ fontSize: 11.5, fontWeight: '500' }}>
                {readableValue(item.furnishing)}
              </Txt>
            </View>
          )}
        </View>

        {/* Assignee Capsule */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: `${c.brand}0D`,
            borderWidth: 1,
            borderColor: `${c.brand}22`,
            paddingHorizontal: 9,
            paddingVertical: 5,
            borderRadius: 10,
            alignSelf: 'flex-start',
          }}
        >
          <User size={12} color={c.brand} />
          <Txt v="caption" style={{ fontSize: 11, fontWeight: '600', color: c.brand }}>
            Assignee: {item.assignedTo?.name || 'Assigned to You'}
          </Txt>
          {item.assignedTo?.role && (
            <Txt v="caption" color="muted" style={{ fontSize: 10 }}>
              ({item.assignedTo.role === 'BROKER_ADMIN' ? 'Admin' : 'Agent'})
            </Txt>
          )}
        </View>
      </Pressable>

      {/* Floating 1-Tap Quick Action Bar */}
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          alignItems: 'center',
          borderTopWidth: 1,
          borderTopColor: `${c.line}70`,
          paddingTop: 10,
        }}
      >
        <Txt v="caption" color="muted" numberOfLines={1} style={{ flex: 1, fontSize: 11 }}>
          {item.sourceType === 'PDF_REGISTER' ? 'Register' : readableValue(item.sourceType)}
          {item.pageNo ? ` · P.${item.pageNo}` : ''}
        </Txt>

        {item.verificationStatus === 'VERIFIED' && <CheckCircle2 size={16} color={c.success} accessibilityLabel="Source reviewed" />}

        {/* 1-Tap Call Owner */}
        {phone && (
          <Pressable
            accessibilityLabel="Call contact"
            onPress={callContact}
            style={{
              padding: 9,
              minWidth: 48,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
              backgroundColor: c.surface2,
              borderWidth: 1,
              borderColor: `${c.line}60`,
            }}
          >
            <Phone size={16} color={c.fg} />
          </Pressable>
        )}

        {/* 1-Tap WhatsApp Share */}
        {cleanPhone ? (
          <Pressable
            accessibilityLabel="WhatsApp contact"
            onPress={whatsAppContact}
            style={{
              padding: 9,
              minWidth: 48,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
              backgroundColor: '#25D36618',
              borderWidth: 1,
              borderColor: '#25D36635',
            }}
          >
            <MessageCircle size={16} color="#25D366" />
          </Pressable>
        ) : null}

        {/* Standard Share */}
        <Pressable
          accessibilityLabel="Share property in CRM Inbox"
          onPress={shareProperty}
          style={{
            padding: 9,
            minWidth: 48,
            minHeight: 48,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 10,
            backgroundColor: `${c.brand}18`,
            borderWidth: 1,
            borderColor: `${c.brand}35`,
          }}
        >
          <Share2 size={16} color={c.brand} />
        </Pressable>
      </View>
    </NativeCard>
  );
}
