/**
 * The survey lineup, in the order the days serve them. Ids are permanent:
 * saved games and stats refer to them, so never renumber or reuse one.
 * Each survey states its measure in the qualifier and cites a source a
 * reviewer can check. Common spellings of an item usually live in the
 * lexicon entry with the same name; aliases here are survey-specific.
 */
import type { Survey } from '../game/types';

export const SURVEYS: readonly Survey[] = [
  {
    id: 1,
    question: 'Biggest countries',
    qualifier: 'by land area',
    unit: 'sq mi',
    category: 'country',
    items: [
      { name: 'Russia', aliases: [], value: '6,323,482' },
      { name: 'China', aliases: [], value: '3,600,947' },
      { name: 'United States', aliases: [], value: '3,531,905' },
      { name: 'Canada', aliases: [], value: '3,461,453' },
      { name: 'Brazil', aliases: [], value: '3,227,096' },
    ],
    source: 'CIA World Factbook, land area, converted from km2',
    asOf: '2024',
  },
  {
    id: 2,
    question: 'Longest rivers',
    qualifier: 'by river system length',
    unit: 'mi',
    category: 'river',
    noise: ['river', 'rio'],
    items: [
      { name: 'Nile', aliases: [], value: '4,132' },
      { name: 'Amazon', aliases: [], value: '4,000' },
      { name: 'Yangtze', aliases: [], value: '3,915' },
      { name: 'Mississippi-Missouri', aliases: [], value: '3,902' },
      { name: 'Yenisei', aliases: [], value: '3,442' },
    ],
    source: 'Encyclopaedia Britannica, longest rivers of the world',
    asOf: '2024',
  },
  {
    id: 3,
    question: 'Biggest planets',
    qualifier: 'by equatorial diameter',
    unit: 'mi',
    category: 'planet',
    noise: ['planet'],
    items: [
      { name: 'Jupiter', aliases: [], value: '88,846' },
      { name: 'Saturn', aliases: [], value: '74,898' },
      { name: 'Uranus', aliases: [], value: '31,763' },
      { name: 'Neptune', aliases: [], value: '30,775' },
      { name: 'Earth', aliases: [], value: '7,926' },
    ],
    source: 'NASA Planetary Fact Sheet, converted from km',
    asOf: '2024',
  },
  {
    id: 4,
    question: 'Most populous countries',
    qualifier: 'by population, 2024',
    category: 'country',
    items: [
      { name: 'India', aliases: [], value: '1.451 billion' },
      { name: 'China', aliases: [], value: '1.419 billion' },
      { name: 'United States', aliases: [], value: '345.4 million' },
      { name: 'Indonesia', aliases: [], value: '283.5 million' },
      { name: 'Pakistan', aliases: [], value: '251.3 million' },
    ],
    source: 'UN World Population Prospects 2024',
    asOf: '2024',
  },
  {
    id: 5,
    question: 'Highest mountains',
    qualifier: 'by summit elevation',
    unit: 'ft',
    category: 'mountain',
    noise: ['mount', 'mt', 'mountain'],
    items: [
      { name: 'Mount Everest', aliases: [], value: '29,032' },
      { name: 'K2', aliases: [], value: '28,251' },
      { name: 'Kangchenjunga', aliases: [], value: '28,169' },
      { name: 'Lhotse', aliases: [], value: '27,940' },
      { name: 'Makalu', aliases: [], value: '27,838' },
    ],
    source: 'Encyclopaedia Britannica; Everest per the 2020 China-Nepal survey; converted from metres',
    asOf: '2024',
  },
];
