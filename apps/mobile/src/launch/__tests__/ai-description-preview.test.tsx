import React from 'react';
import { AiDescriptionPreview } from '@/components/ai-description-preview';
const { act, create } = require('react-test-renderer');
let mockContext = { userId: 'admin', scope: 'firm', epoch: 1 };
const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({
  api: (...args: any[]) => mockApi(...args),
  captureAccountContext: () => ({ ...mockContext }),
  assertAccountContext: (owner: any) => {
    if (owner.epoch !== mockContext.epoch) throw new Error('Account changed');
  },
  errorMessage: (e: Error) => e.message,
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: mockContext.userId, role: 'BROKER_ADMIN' } }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { primary: '#7135eb' } }) }));
jest.mock('lucide-react-native', () => ({ Sparkles: () => null }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Input: 'TestInput',
  Txt: require('react-native').Text,
  Sheet: ({ open, children }: any) => (open ? <>{children}</> : null),
}));
let tree: any;
const button = (title: string) => tree.root.findAll((n: any) => n.props.title === title && n.props.onPress)[0];
beforeEach(() => {
  mockApi.mockReset().mockResolvedValue({ description: 'A factual suggestion.' });
  mockContext = { userId: 'admin', scope: 'firm', epoch: 1 };
});
afterEach(() => act(() => tree?.unmount()));
it('keeps existing text untouched until the author edits the preview and explicitly applies it', async () => {
  const apply = jest.fn();
  act(() => {
    tree = create(<AiDescriptionPreview facts={{ price: 42000 }} description="Original private draft" onApply={apply} />);
  });
  await act(async () => button('Draft with AI').props.onPress());
  expect(apply).not.toHaveBeenCalled();
  const input = tree.root.findAll((n: any) => n.props.accessibilityLabel === 'AI description suggestion')[0];
  act(() => input.props.onChangeText('Edited factual suggestion.'));
  act(() => button('Use description').props.onPress());
  expect(apply).toHaveBeenCalledWith('Edited factual suggestion.');
});
it('cancel and provider failure preserve the existing draft', async () => {
  const apply = jest.fn();
  act(() => {
    tree = create(<AiDescriptionPreview facts={{ price: 42000 }} description="Keep this" onApply={apply} />);
  });
  await act(async () => button('Draft with AI').props.onPress());
  act(() => button('Keep existing text').props.onPress());
  expect(apply).not.toHaveBeenCalled();
  mockApi.mockRejectedValueOnce(new Error('Provider unavailable'));
  await act(async () => button('Draft with AI').props.onPress());
  expect(apply).not.toHaveBeenCalled();
  expect(button('Use description')).toBeUndefined();
});
it('rejects a late suggestion after property facts change and fences a switched account', async () => {
  let complete: any;
  mockApi.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const apply = jest.fn();
  act(() => {
    tree = create(<AiDescriptionPreview facts={{ price: 42000 }} description="Keep this" onApply={apply} />);
  });
  let run: any;
  act(() => {
    run = button('Draft with AI').props.onPress();
  });
  act(() => tree.update(<AiDescriptionPreview facts={{ price: 43000 }} description="Newer draft" onApply={apply} />));
  await act(async () => {
    complete({ description: 'Stale price' });
    await run;
  });
  expect(button('Use description')).toBeUndefined();
  expect(apply).not.toHaveBeenCalled();
  await act(async () => button('Draft with AI').props.onPress());
  mockContext = { ...mockContext, epoch: 2 };
  act(() => tree.update(<AiDescriptionPreview facts={{ price: 43000 }} description="Newer draft" onApply={apply} />));
  expect(button('Use description')).toBeUndefined();
  expect(apply).not.toHaveBeenCalled();
});
