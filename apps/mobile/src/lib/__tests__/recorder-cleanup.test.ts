import { stopRecorderSafely } from '../recorder-cleanup';

describe('native recorder cleanup', () => {
  it('does not access a released recorder beyond its guarded getter', () => {
    const stop = jest.fn();
    expect(() =>
      stopRecorderSafely({
        get isRecording(): boolean {
          throw new Error('Shared object was already released');
        },
        stop,
      }),
    ).not.toThrow();
    expect(stop).not.toHaveBeenCalled();
  });
  it('stops an active recorder and contains asynchronous stop rejection', async () => {
    const stop = jest.fn().mockRejectedValue(new Error('Already stopped'));
    stopRecorderSafely({ isRecording: true, stop });
    await Promise.resolve();
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('leaves an idle recorder alone', () => {
    const stop = jest.fn();
    stopRecorderSafely({ isRecording: false, stop });
    expect(stop).not.toHaveBeenCalled();
  });
});
