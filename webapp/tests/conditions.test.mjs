import test from 'node:test';
import assert from 'node:assert/strict';
import { conditionParts, setCondition } from '../js/conditions.js';

test('condition text and toggling', () => {
  const r = {};
  assert.deepEqual(conditionParts(r), []);
  setCondition(r, 'weather', 'rain'); setCondition(r, 'wind', 'strong'); setCondition(r, 'greens', 'fast');
  assert.deepEqual(conditionParts(r), ['Raining', 'Strong wind', 'Fast greens']);
  setCondition(r, 'wind', 'calm');
  assert.deepEqual(conditionParts(r), ['Raining', 'Calm', 'Fast greens']);
  setCondition(r, 'weather', 'rain');
  assert.equal(r.conditions.weather, undefined);
  assert.equal(conditionParts({ conditions: { weather: 'bogus' } }).length, 0);
});

test('the Wind fills in from the live readings until the player chooses it', async () => {
  const { autoWind, windLevel } = await import('../js/conditions.js');
  assert.equal(windLevel(0.5), 'calm');
  assert.equal(windLevel(3), 'light');
  assert.equal(windLevel(6), 'breezy');
  assert.equal(windLevel(9), 'strong');
  const round = { windLog: [{ speed: 4, gust: 8, from: 90, source: 'live' }, { speed: 5, gust: 5, from: 100, source: 'live' }] };
  assert.equal(autoWind(round), true);
  // (4 + 0.3·4 + 5) / 2 = 5.1 m/s, 18 km/h
  assert.deepEqual(round.conditions, { wind: 'breezy', windAuto: true, windKmh: 18 });
  assert.equal(autoWind(round), false, 'nothing new');
  round.windLog.push({ speed: 15, gust: 18, from: 100, source: 'live' }); // average now 8.7 m/s
  assert.equal(autoWind(round), true);
  assert.equal(round.conditions.wind, 'strong');
  // The player picks Light: it stays, and so does a cleared choice.
  setCondition(round, 'wind', 'light');
  assert.deepEqual(round.conditions, { wind: 'light', windByPlayer: true });
  round.windLog.push({ speed: 1, gust: 1, from: 100, source: 'live' });
  assert.equal(autoWind(round), false);
  setCondition(round, 'wind', 'light');
  assert.equal(round.conditions.wind, undefined);
  assert.equal(autoWind(round), false);
  // No live readings: nothing to fill in. Other conditions are kept.
  const r2 = { conditions: { weather: 'hot' }, windLog: [] };
  assert.equal(autoWind(r2), false);
  r2.windLog.push({ speed: 0.2, gust: 0.5, source: 'live' });
  autoWind(r2);
  assert.deepEqual(r2.conditions, { weather: 'hot', wind: 'calm', windAuto: true, windKmh: 1 });
});
