import React from 'react';
import { useInventoryCompletenessDialog } from '../inventory-completeness-dialog';
const { act, create } = require('react-test-renderer');
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Row: 'TestRow',
  Txt: require('react-native').Text,
  Sheet: ({ open, children }: any) => (open ? children : null),
}));

describe('Partial inventory save confirmation', () => {
  let controls: ReturnType<typeof useInventoryCompletenessDialog>;
  let tree: any;
  function Host() {
    controls = useInventoryCompletenessDialog();
    return controls.dialog;
  }
  beforeEach(async () => {
    await act(async () => {
      tree = create(<Host />);
    });
  });
  afterEach(async () => {
    await act(async () => {
      tree.unmount();
    });
  });
  it('keeps the save pending until explicit Continue and lists only supplied missing fields', async () => {
    let resolution: boolean | undefined;
    await act(async () => {
      void controls.confirm(['Sector / locality', 'Monthly rent'], true).then((value) => {
        resolution = value;
      });
    });
    expect(resolution).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('Sector / locality');
    expect(JSON.stringify(tree.toJSON())).toContain('Availability is not confirmed');
    await act(async () => {
      tree.root
        .findAllByType('TestButton')
        .find((node: any) => node.props.title === 'Continue saving')
        .props.onPress();
    });
    expect(resolution).toBe(true);
    expect(tree.toJSON()).toBeNull();
  });
  it('Edit and unmount cancel without accepting a save; complete input needs no question', async () => {
    let resolution: boolean | undefined;
    await act(async () => {
      void controls.confirm(['Owner phone']).then((value) => {
        resolution = value;
      });
    });
    await act(async () => {
      tree.root
        .findAllByType('TestButton')
        .find((node: any) => node.props.title === 'Edit details')
        .props.onPress();
    });
    expect(resolution).toBe(false);
    expect(await controls.confirm([])).toBe(true);
    let cancelled: boolean | undefined;
    await act(async () => {
      void controls.confirm(['House / plot no.']).then((value) => {
        cancelled = value;
      });
    });
    await act(async () => {
      tree.unmount();
    });
    expect(cancelled).toBe(false);
  });
});
