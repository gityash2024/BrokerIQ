import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Platform,
  Pressable,
  View,
  type FlatListProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView as NativeScrollView,
} from 'react-native';
import { ArrowDownToLine, ArrowUpToLine, MoveVertical } from 'lucide-react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { useTheme } from '@/lib/theme';
import { useT } from '@/lib/i18n';

type Destination = 'top' | 'middle' | 'bottom';

export const LIST_JUMP_IDLE_MS = 1500;

export function useListJump() {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interacting = useRef(0);
  const reducedMotion = useReduceMotion();
  const screenReader = useRef(false);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const idle = useCallback(() => {
    clear();
    if (!interacting.current && !screenReader.current) timer.current = setTimeout(() => setVisible(false), LIST_JUMP_IDLE_MS);
  }, [clear]);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (active) screenReader.current = enabled;
    });
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      screenReader.current = enabled;
      if (enabled) clear();
      else idle();
    });
    return () => {
      active = false;
      clear();
      subscription.remove();
    };
  }, [clear, idle]);
  const reset = useCallback(() => {
    clear();
    interacting.current = 0;
    setVisible(false);
  }, [clear]);
  const measure = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    const eligible = contentOffset.y >= layoutMeasurement.height * 1.75;
    setVisible(eligible);
    if (eligible) idle();
    else clear();
  };
  return {
    visible,
    reducedMotion,
    measure,
    reset,
    hold: () => {
      interacting.current += 1;
      clear();
    },
    release: () => {
      interacting.current = Math.max(0, interacting.current - 1);
      idle();
    },
  };
}

export function ListJumpControls({
  onJump,
  onInteractionStart,
  onInteractionEnd,
}: {
  onJump: (target: Destination) => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View
      accessibilityLabel={t('Jump in results')}
      style={{
        position: 'absolute',
        bottom: 88,
        right: 12,
        gap: 2,
        padding: 2,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
      }}
    >
      {(
        [
          ['top', 'Start of results', ArrowUpToLine],
          ['middle', 'Middle of results', MoveVertical],
          ['bottom', 'End of results', ArrowDownToLine],
        ] as const
      ).map(([target, label, Icon]) => (
        <Pressable
          key={target}
          accessibilityRole="button"
          accessibilityLabel={t(label)}
          onPress={() => onJump(target)}
          onPressIn={onInteractionStart}
          onPressOut={onInteractionEnd}
          onFocus={onInteractionStart}
          onBlur={onInteractionEnd}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }}
        >
          <Icon size={18} color={c.brand} />
        </Pressable>
      ))}
    </View>
  );
}

function useReduceMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(value);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

export function resultPage(to: Destination, totalPages: number) {
  return to === 'top' ? 1 : to === 'middle' ? Math.ceil(totalPages / 2) : totalPages;
}

export function QuickListScroll({
  children,
  page = 1,
  totalPages = 1,
  onPage,
}: {
  children: ReactNode;
  page?: number;
  totalPages?: number;
  onPage?: (page: number) => void;
}) {
  const list = useRef<NativeScrollView>(null);
  const dimensions = useRef({ viewport: 0, height: 0 });
  const { visible, measure, reset, hold, release } = useListJump();
  const reducedMotion = useReduceMotion();

  function jump(to: Destination) {
    const target = resultPage(to, totalPages);
    if (onPage && target !== page) {
      onPage(target);
      list.current?.scrollTo({ y: 0, animated: false });
      reset();
      return;
    }
    const end = Math.max(0, dimensions.current.height - dimensions.current.viewport);
    list.current?.scrollTo({ y: to === 'top' ? 0 : to === 'middle' ? end / 2 : end, animated: !reducedMotion });
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={list}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={64}
        onContentSizeChange={(_, height) => {
          dimensions.current.height = height;
        }}
        onLayout={(event) => {
          dimensions.current.viewport = event.nativeEvent.layout.height;
        }}
        onScroll={measure}
      >
        {children}
      </ScrollView>
      {visible && <ListJumpControls onJump={jump} onInteractionStart={hold} onInteractionEnd={release} />}
    </View>
  );
}

export function JumpFlatList<Item>({
  onScroll,
  onContentSizeChange,
  onLayout,
  scrollEventThrottle,
  horizontal,
  nestedScrollEnabled,
  removeClippedSubviews,
  initialNumToRender,
  maxToRenderPerBatch,
  updateCellsBatchingPeriod,
  windowSize,
  ...props
}: FlatListProps<Item>) {
  const list = useRef<FlatList<Item>>(null);
  const dimensions = useRef({ viewport: 0, height: 0 });
  const { visible, measure, hold, release } = useListJump();
  const reducedMotion = useReduceMotion();
  if (horizontal)
    return (
      <FlatList
        {...props}
        horizontal
        nestedScrollEnabled={nestedScrollEnabled ?? true}
        removeClippedSubviews={removeClippedSubviews ?? Platform.OS === 'android'}
        initialNumToRender={initialNumToRender ?? 4}
        maxToRenderPerBatch={maxToRenderPerBatch ?? 4}
        updateCellsBatchingPeriod={updateCellsBatchingPeriod ?? 50}
        windowSize={windowSize ?? 5}
        onScroll={onScroll}
        onContentSizeChange={onContentSizeChange}
        onLayout={onLayout}
        scrollEventThrottle={scrollEventThrottle}
      />
    );
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <FlatList
        {...props}
        ref={list}
        nestedScrollEnabled={nestedScrollEnabled ?? true}
        removeClippedSubviews={removeClippedSubviews ?? Platform.OS === 'android'}
        initialNumToRender={initialNumToRender ?? 8}
        maxToRenderPerBatch={maxToRenderPerBatch ?? 8}
        updateCellsBatchingPeriod={updateCellsBatchingPeriod ?? 50}
        windowSize={windowSize ?? 7}
        scrollEventThrottle={scrollEventThrottle ?? 64}
        onScroll={(event) => {
          measure(event);
          onScroll?.(event);
        }}
        onLayout={(event) => {
          dimensions.current.viewport = event.nativeEvent.layout.height;
          onLayout?.(event);
        }}
        onContentSizeChange={(width, height) => {
          dimensions.current.height = height;
          onContentSizeChange?.(width, height);
        }}
      />
      {visible && (
        <ListJumpControls
          onInteractionStart={hold}
          onInteractionEnd={release}
          onJump={(to) => {
            const end = Math.max(0, dimensions.current.height - dimensions.current.viewport);
            list.current?.scrollToOffset({ offset: to === 'top' ? 0 : to === 'middle' ? end / 2 : end, animated: !reducedMotion });
          }}
        />
      )}
    </View>
  );
}
