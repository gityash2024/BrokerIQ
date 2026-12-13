import React from 'react';
import { PropertyGradeEditor } from '@/components/property-grade-editor';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
let mockUser: any = { id: 'admin', role: 'BROKER_ADMIN' };
const mockInvalidate = jest.fn().mockResolvedValue(undefined);
const mockToast = { error: jest.fn(), success: jest.fn() };
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mockInvalidate }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  captureAccountContext: () => ({ userId: mockUser.id }),
  assertAccountContext: jest.fn(),
  errorMessage: (e: Error) => e.message,
}));
jest.mock('@/lib/toast', () => ({ toast: { error: (...a: any[]) => mockToast.error(...a), success: (...a: any[]) => mockToast.success(...a) } }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    Txt: Text,
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
    Button: ({ title, ...p }: any) => (
      <Pressable {...p}>
        <Text>{title}</Text>
      </Pressable>
    ),
    Chip: ({ label, ...p }: any) => (
      <Pressable {...p}>
        <Text>{label}</Text>
      </Pressable>
    ),
  };
});
const item: any = { id: 'property', canEdit: true, revision: 1, details: { propertyGrade: 'Grade 1—Luxury' } };
let tree: any;
const button = (label: string) => tree.root.findAll((n: any) => n.props.title === label || n.props.label === label)[0];
beforeEach(() => {
  mockUser = { id: 'admin', role: 'BROKER_ADMIN' };
  (api as jest.Mock).mockResolvedValue({ ...item, revision: 7 });
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
it('loads the latest revision and sends only the selected internal grade', async () => {
  act(() => {
    tree = create(<PropertyGradeEditor item={item} />);
  });
  await act(async () => button('Grade').props.onPress());
  expect(api).toHaveBeenCalledWith('/inventory/property', expect.anything());
  act(() => button('B—Premium').props.onPress());
  await act(async () => button('Save grade').props.onPress());
  expect(api).toHaveBeenLastCalledWith(
    '/inventory/property/grade',
    expect.objectContaining({ method: 'PATCH', body: { grade: 'B—Premium', expectedRevision: 7 } }),
  );
  expect(mockInvalidate).toHaveBeenCalledTimes(3);
});
it.each(['BROKER_AGENT', 'PROPERTY_OWNER'])('keeps grade editing unavailable to %s', (role) => {
  mockUser = { id: 'reader', role };
  act(() => {
    tree = create(<PropertyGradeEditor item={item} />);
  });
  expect(tree.toJSON()).toBeNull();
  expect(api).not.toHaveBeenCalled();
});
it('does not apply a late load or toast after changing account', async () => {
  let resolve!: (v: any) => void;
  (api as jest.Mock).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  act(() => {
    tree = create(<PropertyGradeEditor item={item} />);
  });
  act(() => button('Grade').props.onPress());
  mockUser = { id: 'other-admin', role: 'BROKER_ADMIN' };
  act(() => tree.update(<PropertyGradeEditor item={item} />));
  await act(async () => resolve({ ...item, revision: 99 }));
  expect(button('Save grade')).toBeUndefined();
  expect(mockToast.success).not.toHaveBeenCalled();
  expect(mockToast.error).not.toHaveBeenCalled();
});
it('closes and refreshes the record on a stale revision without retrying a write', async () => {
  act(() => {
    tree = create(<PropertyGradeEditor item={item} />);
  });
  await act(async () => button('Grade').props.onPress());
  (api as jest.Mock).mockRejectedValueOnce(new Error('Property changed. Reopen it.'));
  await act(async () => button('Save grade').props.onPress());
  expect(mockToast.error).toHaveBeenCalledWith('Property changed. Reopen it.');
  expect(api).toHaveBeenCalledTimes(2);
  expect(button('Save grade')).toBeUndefined();
});
