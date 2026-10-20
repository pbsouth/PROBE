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
    unit: 'km²',
    category: 'country',
    items: [
      { name: 'Russia', aliases: [], value: '16,377,742' },
      { name: 'China', aliases: [], value: '9,326,410' },
      { name: 'United States', aliases: [], value: '9,147,593' },
      { name: 'Canada', aliases: [], value: '8,965,121' },
      { name: 'Brazil', aliases: [], value: '8,358,140' },
    ],
    source: 'CIA World Factbook, land area',
    asOf: '2024',
  },
  {
    id: 2,
    question: 'Longest rivers',
    qualifier: 'by length of the river system',
    unit: 'km',
    category: 'river',
    noise: ['river', 'rio'],
    items: [
      { name: 'Nile', aliases: [], value: '6,650' },
      { name: 'Amazon', aliases: [], value: '6,400' },
      { name: 'Yangtze', aliases: [], value: '6,300' },
      { name: 'Mississippi-Missouri', aliases: [], value: '6,275' },
      { name: 'Yenisei', aliases: [], value: '5,539' },
    ],
    source: 'Encyclopaedia Britannica, longest rivers of the world',
    asOf: '2024',
  },
  {
    id: 3,
    question: 'Biggest planets',
    qualifier: 'by equatorial diameter',
    unit: 'km',
    category: 'planet',
    noise: ['planet'],
    items: [
      { name: 'Jupiter', aliases: [], value: '142,984' },
      { name: 'Saturn', aliases: [], value: '120,536' },
      { name: 'Uranus', aliases: [], value: '51,118' },
      { name: 'Neptune', aliases: [], value: '49,528' },
      { name: 'Earth', aliases: [], value: '12,756' },
    ],
    source: 'NASA Planetary Fact Sheet',
    asOf: '2024',
  },
  {
    id: 4,
    question: 'Most populous countries',
    qualifier: 'by population, 2024 estimate',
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
    qualifier: 'by summit elevation above sea level',
    unit: 'm',
    category: 'mountain',
    noise: ['mount', 'mt', 'mountain'],
    items: [
      { name: 'Mount Everest', aliases: [], value: '8,849' },
      { name: 'K2', aliases: [], value: '8,611' },
      { name: 'Kangchenjunga', aliases: [], value: '8,586' },
      { name: 'Lhotse', aliases: [], value: '8,516' },
      { name: 'Makalu', aliases: [], value: '8,485' },
    ],
    source: 'Encyclopaedia Britannica; Everest per the 2020 China-Nepal survey',
    asOf: '2024',
  },
];
