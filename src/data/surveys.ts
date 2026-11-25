/**
 * The rank prompt catalog; data/daily.ts selects each day's lineup. Ids are permanent:
 * saved games and stats refer to them, so never renumber or reuse one.
 * Each survey states its measure in the qualifier and cites a source a
 * reviewer can check. Common spellings of an item usually live in the
 * lexicon entry with the same name; aliases here are survey-specific.
 */
import type { Survey } from '../game/types';

export const SURVEYS: readonly Survey[] = [
  {
    id: 186,
    question: 'Most common four-digit PINs',
    qualifier: 'share of 3.4M leaked 4-digit codes',
    unit: '% of PINs',
    category: 'number',
    theme: 'everyday',
    difficulty: 'easy',
    items: [
      { name: '1234', aliases: ['1 2 3 4', '1-2-3-4'], value: '10.7%' },
      { name: '1111', aliases: ['1 1 1 1', '1-1-1-1'], value: '6.0%' },
      { name: '0000', aliases: ['0 0 0 0', '0-0-0-0'], value: '1.9%' },
      { name: '1212', aliases: ['12 12', '1 2 1 2', '1-2-1-2'], value: '1.2%' },
      { name: '7777', aliases: ['7 7 7 7', '7-7-7-7'], value: '0.7%' },
    ],
    source: 'DataGenetics, PIN Analysis (Nick Berry)',
    asOf: '2012',
  },
  {
    id: 187,
    question: 'Top ice cream toppings in a 2024 US poll',
    qualifier: '% picking it, IDFA/Morning Consult 2024',
    unit: '% of US adults',
    category: 'food',
    theme: 'everyday',
    difficulty: 'easy',
    items: [
      { name: 'Hot fudge', aliases: ['fudge', 'hot fudge sauce', 'fudge sauce'], value: '35%' },
      { name: 'Whipped cream', aliases: ['whip cream', 'whipped topping', 'cool whip', 'reddi wip', 'whip'], value: '29%' },
      { name: 'Caramel', aliases: ['caramel sauce', 'carmel', 'caramel syrup', 'salted caramel'], value: '24%' },
      { name: 'Chocolate sauce', aliases: ['chocolate syrup', 'chocolate', "hershey's syrup", 'hersheys syrup'], value: '21%' },
      { name: 'Nuts', aliases: ['peanuts', 'walnuts', 'pecans', 'almonds', 'chopped nuts', 'nut'], value: '19%' },
    ],
    source: 'IDFA Ice Cream & Frozen Novelty Trends Survey (with Morning Consult), May 2024',
    asOf: '2024',
  },
  {
    id: 188,
    question: 'Currencies used by the most people',
    qualifier: 'by population of users, 2025-26',
    unit: 'people',
    category: 'banknote',
    theme: 'everyday',
    difficulty: 'medium',
    items: [
      { name: 'Indian rupee', aliases: ['rupee', 'rupees', 'INR', 'Indian rupees', 'Indian rupee (INR)'], value: '1.46B' },
      { name: 'Chinese yuan', aliases: ['yuan', 'renminbi', 'RMB', 'CNY', 'Chinese renminbi', 'Chinese yuan renminbi'], value: '1.41B' },
      { name: 'US dollar', aliases: ['dollar', 'dollars', 'USD', 'American dollar', 'United States dollar', 'U.S. dollar', 'US dollars'], value: '390M' },
      { name: 'Euro', aliases: ['euros', 'EUR'], value: '363M' },
      { name: 'Indonesian rupiah', aliases: ['rupiah', 'IDR', 'Indonesian rupiahs'], value: '286M' },
    ],
    source: 'UN World Population Prospects; WorldStats currency pages',
    asOf: '2026',
  },
  {
    id: 189,
    question: 'Biggest cellphone makers by 2007 sales',
    qualifier: 'worldwide units sold, Gartner, 2007',
    unit: 'market share',
    category: 'company',
    theme: 'everyday',
    difficulty: 'easy',
    items: [
      { name: 'Nokia', aliases: ['Nokia Corporation'], value: '37.8%' },
      { name: 'Motorola', aliases: ['Moto', 'Motorola Inc'], value: '14.3%' },
      { name: 'Samsung', aliases: ['Samsung Electronics'], value: '13.4%' },
      { name: 'Sony Ericsson', aliases: ['SonyEricsson', 'Sony-Ericsson', 'Sony', 'Ericsson'], value: '8.8%' },
      { name: 'LG', aliases: ['LG Electronics', 'Lucky Goldstar', 'LG Electronic'], value: '6.8%' },
    ],
    source: 'Gartner, worldwide mobile phone sales to end users, 2007 (via InfoWorld/TechCrunch)',
    asOf: '2007',
  },
  {
    id: 190,
    question: 'Most Winter Olympic golds, by country',
    qualifier: 'all-time golds thru 2026, IOC codes',
    unit: 'golds',
    category: 'country',
    theme: 'sports',
    difficulty: 'medium',
    items: [
      { name: 'Norway', aliases: ['NOR', 'Norge'], value: '166' },
      { name: 'United States', aliases: ['USA', 'US', 'United States of America', 'America', 'U.S.', 'U.S.A.'], value: '126' },
      { name: 'Germany', aliases: ['GER', 'Deutschland'], value: '113' },
      { name: 'Canada', aliases: ['CAN'], value: '82' },
      { name: 'Soviet Union', aliases: ['USSR', 'URS', 'U.S.S.R.', 'Soviet Union (USSR)', 'Soviets', 'CCCP'], value: '78' },
    ],
    source: 'Wikipedia, All-time Olympic Games medal table',
    asOf: '2026',
  },
  {
    id: 191,
    question: 'Pizzas ordered most for delivery in Italy',
    qualifier: 'by Deliveroo Italy home-delivery orders',
    category: 'food',
    theme: 'everyday',
    difficulty: 'medium',
    items: [
      { name: 'Margherita', aliases: ['pizza margherita', 'margarita'] },
      { name: 'Diavola', aliases: ['pizza diavola', 'devil pizza', 'spicy salami', 'pepperoni'] },
      { name: 'Capricciosa', aliases: ['pizza capricciosa'] },
      { name: 'Marinara', aliases: ['pizza marinara'] },
      { name: 'Margherita with buffalo mozzarella', aliases: ['margherita di bufala', 'bufala', 'margherita bufala', 'buffalo margherita', 'pizza bufala'] },
    ],
    source: 'Deliveroo Italy Pizza Day order ranking',
    asOf: '2022',
  },
];
