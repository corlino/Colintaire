import { expect, test } from '@playwright/test';
import { winnableSeed } from '../tests/helpers';

// The dev server answers /api/scores from memory (server/devPlugin.ts), shared by every test in the run.
test('a real win can be submitted and appears on the leaderboard', async ({ page }, info) => {
  // A random deal each time, so the server's one-entry-per-game rule never refuses a rerun.
  const { seed, actions } = winnableSeed('classic', 1 + Math.floor(Math.random() * 1e6));
  const alias = { 'iPhone 13 mini': 'MINI', 'iPhone 15 Pro Max': 'MAX' }[info.project.name] ?? 'DESK';
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(
    ([s, list]) => {
      window.__colintaire!.newGame({ seed: s, mode: 'classic' });
      for (const a of list.slice(0, -1)) window.__colintaire!.dispatch(a);
    },
    [seed, actions] as const,
  );
  await page.clock.fastForward('02:00'); // a believable playing time
  await page.evaluate((last) => window.__colintaire!.dispatch(last), actions[actions.length - 1]!);

  const win = page.getByRole('dialog', { name: 'You Won' });
  await page.clock.fastForward(1000);
  await expect(win).toBeVisible();
  await win.getByRole('textbox').fill(alias.toLowerCase());
  await expect(win.getByRole('textbox')).toHaveValue(alias);
  await win.getByRole('button', { name: 'Submit' }).click();
  await expect(win.getByText(/You’re #\d+ on the Classic leaderboard!/)).toBeVisible();

  await win.getByRole('button', { name: 'View leaderboard' }).click();
  const board = page.getByRole('dialog', { name: 'Leaderboard' });
  const row = board.locator('tr[aria-current="true"]');
  await expect(row).toContainText(alias);
  await expect(row).toContainText('2:00');
});

test('the trophy in New Game opens the leaderboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /new game/ }).click();
  await page.getByRole('dialog', { name: 'New Game' }).getByRole('button', { name: 'Leaderboard' }).click();
  const board = page.getByRole('dialog', { name: 'Leaderboard' });
  await expect(board).toBeVisible();
  await board.getByRole('radio', { name: 'Vegas' }).click();
  await expect(board.getByText('Ranked by balance at the moment of the win.')).toBeVisible();
});
