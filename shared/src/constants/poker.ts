import type { BotDifficulty, Card, HandCategory, TableSettings } from '../types/index.js';

export const HAND_CATEGORY_RANK: Record<HandCategory, number> = {
  HIGH_CARD: 1,
  ONE_PAIR: 2,
  TWO_PAIR: 3,
  THREE_OF_A_KIND: 4,
  STRAIGHT: 5,
  FLUSH: 6,
  FULL_HOUSE: 7,
  FOUR_OF_A_KIND: 8,
  STRAIGHT_FLUSH: 9,
  ROYAL_FLUSH: 10,
};

export const HAND_CATEGORY_NAMES: Record<HandCategory, string> = {
  HIGH_CARD: 'High Card',
  ONE_PAIR: 'One Pair',
  TWO_PAIR: 'Two Pair',
  THREE_OF_A_KIND: 'Three of a Kind',
  STRAIGHT: 'Straight',
  FLUSH: 'Flush',
  FULL_HOUSE: 'Full House',
  FOUR_OF_A_KIND: 'Four of a Kind',
  STRAIGHT_FLUSH: 'Straight Flush',
  ROYAL_FLUSH: 'Royal Flush',
};

export interface HandRankingReference {
  /** Rank from #1 (Royal Flush, strongest) to #10 (High Card, weakest). */
  rank: number;
  category: HandCategory;
  name: string;
  description: string;
  sampleHand: [Card, Card, Card, Card, Card];
}

export const HAND_RANKINGS_REFERENCE: HandRankingReference[] = [
  {
    rank: 1,
    category: 'ROYAL_FLUSH',
    name: 'Royal Flush',
    description: 'A, K, Q, J, 10 all of the same suit. The rarest and highest possible hand.',
    sampleHand: [
      { rank: 14, suit: 'spades' },
      { rank: 13, suit: 'spades' },
      { rank: 12, suit: 'spades' },
      { rank: 11, suit: 'spades' },
      { rank: 10, suit: 'spades' },
    ],
  },
  {
    rank: 2,
    category: 'STRAIGHT_FLUSH',
    name: 'Straight Flush',
    description: 'Five consecutive cards of the same suit.',
    sampleHand: [
      { rank: 9, suit: 'hearts' },
      { rank: 8, suit: 'hearts' },
      { rank: 7, suit: 'hearts' },
      { rank: 6, suit: 'hearts' },
      { rank: 5, suit: 'hearts' },
    ],
  },
  {
    rank: 3,
    category: 'FOUR_OF_A_KIND',
    name: 'Four of a Kind',
    description: 'Four cards of the same rank plus one side card (kicker).',
    sampleHand: [
      { rank: 14, suit: 'spades' },
      { rank: 14, suit: 'hearts' },
      { rank: 14, suit: 'diamonds' },
      { rank: 14, suit: 'clubs' },
      { rank: 13, suit: 'spades' },
    ],
  },
  {
    rank: 4,
    category: 'FULL_HOUSE',
    name: 'Full House',
    description: 'Three cards of one rank paired with two cards of another rank.',
    sampleHand: [
      { rank: 13, suit: 'spades' },
      { rank: 13, suit: 'hearts' },
      { rank: 13, suit: 'diamonds' },
      { rank: 10, suit: 'clubs' },
      { rank: 10, suit: 'spades' },
    ],
  },
  {
    rank: 5,
    category: 'FLUSH',
    name: 'Flush',
    description: 'Any five cards of the same suit, not in sequence.',
    sampleHand: [
      { rank: 14, suit: 'diamonds' },
      { rank: 11, suit: 'diamonds' },
      { rank: 8, suit: 'diamonds' },
      { rank: 5, suit: 'diamonds' },
      { rank: 2, suit: 'diamonds' },
    ],
  },
  {
    rank: 6,
    category: 'STRAIGHT',
    name: 'Straight',
    description: 'Five consecutive cards of mixed suits.',
    sampleHand: [
      { rank: 10, suit: 'spades' },
      { rank: 9, suit: 'hearts' },
      { rank: 8, suit: 'clubs' },
      { rank: 7, suit: 'diamonds' },
      { rank: 6, suit: 'spades' },
    ],
  },
  {
    rank: 7,
    category: 'THREE_OF_A_KIND',
    name: 'Three of a Kind',
    description: 'Three cards of the same rank plus two unrelated kickers.',
    sampleHand: [
      { rank: 12, suit: 'spades' },
      { rank: 12, suit: 'hearts' },
      { rank: 12, suit: 'clubs' },
      { rank: 14, suit: 'diamonds' },
      { rank: 7, suit: 'spades' },
    ],
  },
  {
    rank: 8,
    category: 'TWO_PAIR',
    name: 'Two Pair',
    description: 'Two cards of one rank, two cards of another rank, and one kicker.',
    sampleHand: [
      { rank: 11, suit: 'spades' },
      { rank: 11, suit: 'hearts' },
      { rank: 4, suit: 'clubs' },
      { rank: 4, suit: 'diamonds' },
      { rank: 14, suit: 'spades' },
    ],
  },
  {
    rank: 9,
    category: 'ONE_PAIR',
    name: 'One Pair',
    description: 'Two cards of the same rank plus three unrelated kickers.',
    sampleHand: [
      { rank: 10, suit: 'spades' },
      { rank: 10, suit: 'hearts' },
      { rank: 14, suit: 'clubs' },
      { rank: 9, suit: 'diamonds' },
      { rank: 3, suit: 'spades' },
    ],
  },
  {
    rank: 10,
    category: 'HIGH_CARD',
    name: 'High Card',
    description: 'When no other hand is made, the highest card plays.',
    sampleHand: [
      { rank: 14, suit: 'spades' },
      { rank: 12, suit: 'hearts' },
      { rank: 9, suit: 'clubs' },
      { rank: 6, suit: 'diamonds' },
      { rank: 2, suit: 'spades' },
    ],
  },
];

export interface BotDifficultyProfile {
  id: BotDifficulty;
  label: string;
  tagline: string;
  description: string;
  thinkingDelayRangeMs: [number, number];
}

export const BOT_DIFFICULTY_PROFILES: Record<BotDifficulty, BotDifficultyProfile> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    tagline: 'Loose & Passive',
    description: 'Plays too many hands, calls too often, rarely bluffs or raises.',
    thinkingDelayRangeMs: [450, 950],
  },
  mid: {
    id: 'mid',
    label: 'Mid',
    tagline: 'TAG Regular',
    description: 'Tight-aggressive fundamentals with sensible bet sizing and position awareness.',
    thinkingDelayRangeMs: [600, 1250],
  },
  high: {
    id: 'high',
    label: 'High',
    tagline: 'Balanced Shark',
    description: 'Uses pot odds, equity draws, balanced bluffs, and opponent tendencies.',
    thinkingDelayRangeMs: [750, 1550],
  },
  cracked: {
    id: 'cracked',
    label: 'Cracked',
    tagline: 'Exploitative GTO',
    description: 'Mixes frequencies, applies relentless pressure, and exploits player leaks.',
    thinkingDelayRangeMs: [800, 1800],
  },
};

export const BOT_DEFAULT_NAMES: string[] = [
  'AceBot',
  'Chippy',
  'VegasVic',
  'SolverSam',
  'BluffBetty',
  'RiverRat',
  'MaverickAI',
  'Sharky',
];

export const PLAYER_AVATARS: string[] = [
  '🦊',
  '🦁',
  '🐼',
  '🦉',
  '🦈',
  '🐙',
  '🎭',
  '🃏',
  '👑',
  '⚡',
  '🔥',
  '💎',
];

export const DEFAULT_TABLE_SETTINGS: TableSettings = {
  startingChips: 1000,
  smallBlind: 10,
  bigBlind: 20,
  blindEscalationMinutes: null,
  turnTimerSeconds: 30,
  allowRebuy: true,
  beginnerAssistEnabled: true,
};
