import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { FilterDensityContext } from '@/lib/filter-density';

function fields(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment ? fields(child.props.children) : [child],
  );
}

/** Pair related filters without changing their order, values or callbacks. */
export function CompactFilterGrid({ children }: { children: ReactNode }) {
  const { width, fontScale } = useWindowDimensions();
  const columns = width >= 360 && fontScale <= 1.25 ? 2 : 1;
  return (
    <FilterDensityContext.Provider value={true}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
        {fields(children).map((child, index) => (
          <View key={isValidElement(child) ? (child.key ?? index) : index} style={{ flexBasis: columns === 2 ? '47%' : '100%', flexGrow: 1, minWidth: 0 }}>
            {child}
          </View>
        ))}
      </View>
    </FilterDensityContext.Provider>
  );
}
