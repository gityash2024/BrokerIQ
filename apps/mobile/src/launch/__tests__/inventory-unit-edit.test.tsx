import React from 'react';
import { InventoryEditorForm } from '../../../app/inventory-edit';
import { InventoryUnitFields } from '../inventory-unit-fields';
import { saveDraft } from '../drafts';
const { act, create } = require('react-test-renderer');
let mockParams: any = {};
let mockUser: any = { id: 'broker', role: 'BROKER_ADMIN' };
let mockRecord: any;
let mockDraft: any = null;
const mockShell = ({ children }: any) => <>{children}</>;
jest.mock('expo-crypto', () => ({ randomUUID: () => 'af6bf6ba-a606-44ab-a0cf-2c4e260e9d31' }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({ captureAccountContext: () => ({ userId: 'broker' }), api: async () => mockRecord, errorMessage: String }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn() } }));
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: any) => <>{children}</> }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }), useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/components/workspace-heading', () => ({ FormHeading: () => null, FormIntro: () => null }));
jest.mock('@/components/assistant-menu-action', () => ({ AssistantMenuAction: () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: ({ children }: any) => <>{children}</> }));
jest.mock('@/launch/screen', () => ({ BrokerScreen: (props: any) => mockShell(props), NativeCard: (props: any) => mockShell(props) }));
jest.mock('@/launch/legacy-draft-recovery', () => ({ LegacyDraftRecovery: () => null }));
jest.mock('@/launch/inventory-folder-controls', () => ({ NativeInventoryFolderControls: () => null, useInventoryFolderDefinitions: () => ({ data: [] }) }));
jest.mock('@/launch/property-extras', () => ({ NativePropertyExtras: (props: any) => mockShell(props), NativeTenantTypes: (props: any) => mockShell(props) }));
jest.mock('@/launch/property-media', () => ({ NativePropertyMedia: () => null }));
jest.mock('@/launch/property-date-field', () => ({ PropertyDateField: () => null }));
jest.mock('@/launch/form', () => ({ ChoiceField: () => null }));
jest.mock('@/launch/survey-contact-fields', () => ({ SurveyContactFields: () => null }));
jest.mock('@/launch/survey-location-field', () => ({ SurveyLocationField: () => null }));
jest.mock('@/launch/survey-property-matches', () => ({ SurveyPropertyMatches: () => null }));
jest.mock('@/launch/inventory-unit-fields', () => ({ InventoryUnitFields: () => null }));
jest.mock('@/launch/drafts', () => ({
  editableDraft: async () => mockDraft,
  getLocalDraft: async () => mockDraft,
  decodeDraft: (draft: any) => ({ ...draft.payload }),
  saveDraft: jest.fn(async () => undefined),
}));
jest.mock('@/ui', () => {
  const { View, Text } = require('react-native');
  return {
    Txt: Text,
    Input: () => null,
    Button: View,
    Row: View,
    Screen: View,
    Header: View,
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
  };
});
let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
  jest.useRealTimers();
});
const renderEditor = async (ownerMode = false) => {
  await act(async () => {
    tree = create(<InventoryEditorForm ownerMode={ownerMode} />);
  });
};
beforeEach(() => {
  mockParams = {};
  mockDraft = null;
  mockUser = { id: 'broker', role: 'BROKER_ADMIN' };
  mockRecord = {
    id: 'existing',
    revision: 7,
    sector: 'Sector 46',
    houseNo: '384',
    roomKind: 'RK',
    monthlyRent: 26000,
    photoUrls: ['https://files.example/original.jpg'],
  };
});
it.each([undefined, 'existing'])('offers Add unit for %s and preserves new unit drafts after edits', async (id) => {
  mockParams = id ? { id } : {};
  await renderEditor();
  const add = tree.root.findByProps({ title: '+ Add unit' });
  expect(add.props.disabled).toBe(false);
  await act(async () => add.props.onPress());
  const editor = tree.root.findByType(InventoryUnitFields);
  expect(editor.props.number).toBe(2);
  await act(async () => editor.props.onChange((unit: any) => ({ ...unit, configuration: '2_BHK', floor: '2' })));
  expect(saveDraft).toHaveBeenLastCalledWith(
    id ? 'PROPERTY_EDIT' : 'PROPERTY_CREATE',
    expect.any(String),
    expect.objectContaining({
      _additionalUnits: [{ configuration: '2_BHK', floor: '2' }],
      ...(id ? { photoUrls: mockRecord.photoUrls, _editorBaseline: mockRecord } : {}),
    }),
    expect.any(String),
    expect.any(Object),
  );
  await act(async () => tree.root.findByType(InventoryUnitFields).props.onRemove());
  expect(tree.root.findAllByType(InventoryUnitFields)).toHaveLength(0);
});
it('keeps a delegated edit-only account from creating units', async () => {
  mockParams = { id: 'existing' };
  mockUser = { id: 'delegate', role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:edit'] };
  await renderEditor();
  expect(tree.root.findByProps({ title: '+ Add unit' }).props.disabled).toBe(true);
});
it.each(['OWNER', 'SURVEY'])('retains the existing %s editor scope', async (kind) => {
  mockParams = { id: 'existing' };
  if (kind === 'SURVEY') mockRecord = { ...mockRecord, sourceType: 'SURVEY', status: 'DRAFT' };
  await renderEditor(kind === 'OWNER');
  expect(tree.root.findAllByProps({ title: '+ Add unit' })).toHaveLength(0);
});

it('Half editing exposes visible numeric values and no hidden address or unit controls', async () => {
  mockParams = { id: 'existing' };
  mockUser = { id: 'agent', role: 'BROKER_AGENT' };
  mockRecord = { ...mockRecord, detailAccessMode: 'HALF', houseNo: null, ownerPhone: null, photoUrls: [], canEdit: true };
  await renderEditor();
  expect(tree.root.findAllByType(InventoryUnitFields)).toHaveLength(0);
  expect(tree.root.findAllByProps({ title: '+ Add unit' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ label: 'House / plot no.' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ label: 'Monthly rent ₹' }).length).toBeGreaterThan(0);
});

it.each([undefined, '2027-01-01T00:00:00.000Z'])('expires a restored Full draft using the fresh grant, overriding its old deadline %s', async (oldDeadline) => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-07T16:00:00.000Z'));
  mockParams = { id: 'existing' };
  mockUser = { id: 'agent', role: 'BROKER_AGENT' };
  mockDraft = { id: 'draft', payload: { ...mockRecord, detailAccessMode: 'FULL', detailAccessExpiresAt: oldDeadline, houseNo: 'Private unsaved draft' } };
  mockRecord = { ...mockRecord, detailAccessMode: 'FULL', detailAccessExpiresAt: '2026-12-07T16:00:02.000Z', canEdit: true };
  await renderEditor();
  expect(tree.root.findByProps({ label: 'House / plot no.' }).props.value).toBe('Private unsaved draft');
  await act(async () => jest.advanceTimersByTime(2001));
  expect(tree.root.findAllByProps({ label: 'House / plot no.' })).toHaveLength(0);
  expect(tree.root.findByProps({ title: 'Refresh' })).toBeTruthy();
  expect(mockDraft.payload.houseNo).toBe('Private unsaved draft');
});
