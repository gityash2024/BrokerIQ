import { useCompactFilters } from '@/lib/filter-density';
import { useRef, useState } from 'react';
import { PanResponder, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { areaScale, areaSliderAmount, formatAreaAmount } from '@brokeriq/shared';
import { fonts, useTheme } from '@/lib/theme';
export function AreaInput({ label, unit, value = '', onChangeText, editable, ...props }: TextInputProps & { label?: string; unit?: string }) {
  const { c } = useTheme();
  const compact = useCompactFilters();
  const [manual, setManual] = useState(false);
  const scale = areaScale(unit);
  const track = useRef<View>(null),
    geometry = useRef({ left: 0, width: 1 });
  const latest = useRef({ unit: unit, onChangeText, editable });
  latest.current = { unit: unit, onChangeText, editable };
  const update = (pageX: number) => {
    if (latest.current.editable !== false)
      latest.current.onChangeText?.(String(areaSliderAmount((pageX - geometry.current.left) / geometry.current.width, latest.current.unit)));
  };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.editable !== false,
      onMoveShouldSetPanResponder: () => latest.current.editable !== false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const x = event.nativeEvent.pageX;
        track.current?.measureInWindow((left, _y, width) => {
          geometry.current = { left, width: Math.max(1, width) };
          update(x);
        });
      },
      onPanResponderMove: (_event, gesture) => update(gesture.moveX),
    }),
  ).current;
  const color = { color: c.fg },
    small = { color: c.muted, fontSize: 12, fontFamily: fonts.body };
  return (
    <View style={{ gap: 4, paddingVertical: 2 }}>
      {!!label && <Text style={small}>{label}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: compact ? 'wrap' : 'nowrap', alignItems: 'center', gap: 6 }}>
        <Text style={[color, { flex: 1, minWidth: compact ? 55 : undefined, fontSize: compact ? 13 : undefined, fontFamily: fonts.semibold }]}>
          {value === '' ? 'Not set' : formatAreaAmount(Number(value))}
        </Text>

        <Pressable
          disabled={editable === false}
          accessibilityRole="button"
          accessibilityLabel="Enter area manually"
          accessibilityState={{ expanded: manual }}
          hitSlop={4}
          onPress={() => setManual(!manual)}
          style={{ minWidth: 36, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.line, borderRadius: 10 }}
        >
          <Text style={[color, { fontSize: 22 }]}>+</Text>
        </Pressable>
        <Pressable
          disabled={editable === false}
          accessibilityRole="button"
          accessibilityLabel="Clear area"
          hitSlop={4}
          style={{ minWidth: 40, minHeight: 40, justifyContent: 'center', alignItems: 'center' }}
          onPress={() => onChangeText?.('')}
        >
          <Text style={small}>Clear</Text>
        </Pressable>
      </View>
      <View
        ref={track}
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label || props.accessibilityLabel || 'Area'}
        accessibilityValue={{
          min: 0,
          max: Math.max(scale.max, Number(value) || 0),
          now: Number(value) || 0,
          text: value === '' ? 'Not set' : formatAreaAmount(Number(value)),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (editable !== false)
            onChangeText?.(
              String(
                Number(
                  Math.max(0, Math.min(scale.max, (Number(value) || 0) + (e.nativeEvent.actionName === 'increment' ? scale.step : -scale.step))).toFixed(4),
                ),
              ),
            );
        }}
        style={{ height: 44, justifyContent: 'center' }}
      >
        <View style={{ height: 5, borderRadius: 3, backgroundColor: c.line }} />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${Math.min(100, ((Number(value) || 0) / scale.max) * 100)}%` as `${number}%`,
            marginLeft: -10,
            width: 20,
            height: 20,
            borderRadius: 10,
            backgroundColor: c.brand,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={small}>0</Text>
        <Text style={small}>
          {formatAreaAmount(scale.max)}
          {unit ? ` ${scale.label}` : ''}
        </Text>
      </View>
      {manual && (
        <TextInput
          {...props}
          value={value}
          editable={editable}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          placeholder="Enter exact area"
          placeholderTextColor={c.muted}
          style={{
            borderWidth: 1,
            borderColor: c.line,
            color: c.fg,
            backgroundColor: c.surface,
            paddingHorizontal: 10,
            paddingVertical: 8,
            minHeight: 44,
            borderRadius: 10,
          }}
        />
      )}
      {Number(value) > scale.max && !manual && <Text style={small}>Saved area retained. Use + to edit.</Text>}
    </View>
  );
}
