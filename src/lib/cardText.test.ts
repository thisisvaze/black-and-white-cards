import assert from 'node:assert/strict';
import test from 'node:test';
import { evenEdges, findGrid, finishCardText, isFooterLine, pickMarker } from './cardText.ts';

test('card text becomes one tidy line with a marker for each blank', () => {
  assert.equal(finishCardText('My plant died\nof ____ .'), 'My plant died of ____.');
  assert.equal(finishCardText('Trust me, ______________ beats\n_____!'), 'Trust me, ____ beats ____!');
  assert.equal(finishCardText('She whispered, “ ____ ” and left.'), 'She whispered, "____" and left.');
  assert.equal(finishCardText('A last-\nminute idea, and | don’t care.'), "A last-minute idea, and I don't care.");
  assert.equal(finishCardText('#save\n____'), '#save____');
});

test('footers and pick badges are kept apart from card text', () => {
  assert.equal(isFooterLine('PICK 2'), true);
  assert.equal(isFooterLine('Pick a card'), false);
  assert.equal(pickMarker('Draw 2 Pick 3'), 3);
  assert.equal(pickMarker('Two geese'), 1);
});

test('missing outer edges are filled in, and uneven lines are not a grid', () => {
  assert.deepEqual(evenEdges([200, 300, 400], 510), [0, 100, 200, 300, 400, 500]);
  assert.equal(evenEdges([100, 200, 450], 510), null);
});

test('cut lines are found on light and dark sheets, and a blank page has none', () => {
  const sheet = (background: number, line: number) => {
    const width = 420;
    const height = 520;
    const data = new Uint8ClampedArray(width * height * 4).fill(background);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if ((x - 10) % 100 && (y - 10) % 100) continue;
        data.fill(line, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
    }
    return { data, width, height };
  };
  for (const page of [sheet(255, 0), sheet(30, 255)]) {
    const grid = findGrid(page);
    assert.deepEqual(grid?.cols.map(Math.round), [10, 110, 210, 310, 410]);
    assert.deepEqual(grid?.rows.map(Math.round), [10, 110, 210, 310, 410, 510]);
  }
  assert.equal(findGrid(sheet(255, 255)), null);
  assert.equal(findGrid(sheet(255, 255), true)?.cols.length, 5);
});
