import { describe, expect, it } from 'vitest';
import { decadeLabel } from './copy';
import { fullNumber, readUnit } from './magnitude';

describe('a unit with a magnitude word', () => {
  it.each([
    ['million dollars', { word: 'million', factor: 1e6, noun: 'dollars' }],
    ['millions of people', { word: 'million', factor: 1e6, noun: 'people' }],
    ['thousand tonnes', { word: 'thousand', factor: 1e3, noun: 'tonnes' }],
    ['Billion wings', { word: 'billion', factor: 1e9, noun: 'wings' }],
    ['trillion Zimbabwe dollars', { word: 'trillion', factor: 1e12, noun: 'Zimbabwe dollars' }],
  ])('splits %s', (unit, expected) => {
    expect(readUnit(unit)).toEqual(expected);
  });

  it.each(['keys', 'US dollars', 'millionaires', 'tonnes per million people', 'million'])('leaves %s alone', (unit) => {
    expect(readUnit(unit)).toEqual({ word: null, factor: 1, noun: unit });
  });
});

describe('a number written out in full', () => {
  it.each([
    [800, 1e6, '800,000,000'],
    [9.3, 1e6, '9,300,000'],
    [1.47, 1e9, '1,470,000,000'],
    [0.25, 1e6, '250,000'],
    [10_000, 1e12, '10,000,000,000,000,000'],
    [16.1, 1e12, '16,100,000,000,000'],
    [13.8, 1, '13.8'],
  ])('writes %s times %s', (value, factor, text) => {
    expect(fullNumber(value, factor)).toBe(text);
  });
});

it('shortens a scale label by thousands', () => {
  expect([500, 20_000, 2.5e9, 1e16].map(decadeLabel)).toEqual(['500', '20K', '2.5B', '10,000T']);
});
