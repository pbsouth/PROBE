// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Slider, type SliderProps } from './Slider';

let host: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
let resize: () => void = () => {};

async function render(props: Partial<SliderProps> = {}) {
  await act(async () => root.render(createElement(Slider, {
    value: 0.5,
    onChange,
    label: 'Estimate',
    valueText: '100 kilometres',
    ...props,
  })));
  const slider = host.querySelector<HTMLElement>('[role="slider"]')!;
  slider.getBoundingClientRect = () => new DOMRect(20, 0, 212, 48);
  return slider;
}

async function pointer(slider: HTMLElement, type: string, clientX: number) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { clientX, pointerId: 1 });
  await act(async () => slider.dispatchEvent(event));
}

async function key(slider: HTMLElement, value: string) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: value });
  await act(async () => slider.dispatchEvent(event));
  return event;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      resize = callback;
    }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(212);
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '2px' }));
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: vi.fn() });
  onChange.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('estimate slider', () => {
  it.each([
    ['ArrowRight', 0.505], ['ArrowUp', 0.505], ['ArrowLeft', 0.495], ['ArrowDown', 0.495],
    ['PageUp', 0.55], ['PageDown', 0.45], ['Home', 0], ['End', 1],
  ])('keeps the existing %s keyboard movement', async (value, expected) => {
    const slider = await render();
    expect((await key(slider, value as string)).defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('captures a drag and quantises pointer positions within the existing bounds', async () => {
    const slider = await render();
    await pointer(slider, 'pointerdown', 126);
    expect(slider.setPointerCapture).toHaveBeenCalledWith(1);
    expect(document.activeElement).toBe(slider);
    expect(onChange).toHaveBeenLastCalledWith(0.5);
    await pointer(slider, 'pointermove', -100);
    expect(onChange).toHaveBeenLastCalledWith(0);
    await pointer(slider, 'pointermove', 400);
    expect(onChange).toHaveBeenLastCalledWith(1);
    await pointer(slider, 'pointerup', 400);
    onChange.mockClear();
    await pointer(slider, 'pointermove', 126);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('prints the short end labels only where the full ones would collide', async () => {
    const ends = (slider: HTMLElement) => [...slider.querySelectorAll('[data-slider-end]')].map((el) => el.textContent);
    const short = { minShort: '20M', maxShort: '2.5B' };
    expect(ends(await render({ scale: { marks: [], min: '5', max: '200', ...short } }))).toEqual(['5', '200']);
    expect(ends(await render({ scale: { marks: [], min: '20,000,000', max: '2,500,000,000', ...short } }))).toEqual(['20M', '2.5B']);
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
    const slider = host.querySelector<HTMLElement>('[role="slider"]')!;
    width.mockReturnValue(400);
    await act(async () => resize());
    expect(ends(slider)).toEqual(['20,000,000', '2,500,000,000']);
    width.mockReturnValue(212);
    await act(async () => resize());
    expect(ends(slider)).toEqual(['20M', '2.5B']);
  });

  it('ignores keyboard and pointer input while disabled', async () => {
    const slider = await render({ disabled: true });
    await key(slider, 'ArrowRight');
    await pointer(slider, 'pointerdown', 126);
    await pointer(slider, 'pointermove', 200);
    expect(onChange).not.toHaveBeenCalled();
    expect(slider.tabIndex).toBe(-1);
    expect(slider.getAttribute('aria-disabled')).toBe('true');
  });

  it('ends an active drag when disabled and does not resume it on re-enable', async () => {
    const slider = await render();
    await pointer(slider, 'pointerdown', 126);
    await render({ disabled: true });
    onChange.mockClear();
    await pointer(slider, 'pointermove', 200);
    expect(onChange).not.toHaveBeenCalled();
    await render();
    await pointer(slider, 'pointermove', 220);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows no answer until it is revealed', async () => {
    const slider = await render();
    expect(slider.querySelector('[data-slider-pin], [data-slider-tag], [data-slider-trail]')).toBeNull();
  });

  it('pins the revealed answer on the track and lights the run from the thumb to it', async () => {
    const slider = await render({ value: 0.75, disabled: true, reveal: { at: 0.25, label: '8,849', near: true } });
    const pin = slider.querySelector<HTMLElement>('[data-slider-pin]')!;
    const tag = slider.querySelector<HTMLElement>('[data-slider-tag]')!;
    const trail = slider.querySelector<HTMLElement>('[data-slider-trail]')!;
    // Travel is 200px (212 less the 12px thumb): the pin rests at 50px, the thumb at 150px.
    expect(pin.style.transform).toBe('translateX(50px)');
    expect(pin.dataset.sliderPin).toBe('near');
    expect(trail.style).toMatchObject({ left: '56px', width: '100px' });
    expect(tag.textContent).toBe('8,849');
    expect(tag.getAttribute('aria-hidden')).toBe('true');
    await render({ value: 0.75, disabled: true, reveal: { at: 0.25, label: '8,849', near: false } });
    expect(pin.dataset.sliderPin).toBe('far');
  });

  it.each([
    [0.5, '66px'],
    [0.02, '0px'],
    [0.98, '132px'],
  ])('centres the tag under a pin at %s without leaving the track', async (at, left) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
    const slider = await render({ disabled: true, reveal: { at, label: '1,230,000', near: false } });
    expect(slider.querySelector<HTMLElement>('[data-slider-tag]')!.style.left).toBe(left);
  });

  it.each(['pointercancel', 'lostpointercapture'])('ends a drag on %s', async (type) => {
    const slider = await render();
    await pointer(slider, 'pointerdown', 126);
    await pointer(slider, type, 126);
    onChange.mockClear();
    await pointer(slider, 'pointermove', 200);
    expect(onChange).not.toHaveBeenCalled();
  });
});
