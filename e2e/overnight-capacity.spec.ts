import { expect, test } from './app.ts';

test('onboarding estimates overnight output and shows when Qwen is too large', async ({
  night,
  open,
}) => {
  const list = night.model.list;
  night.model.list = async () => ({
    ...(await list()),
    hardware: {
      chip: 'Apple M3 Pro',
      memoryBytes: 36 * 2 ** 30,
      unifiedMemory: true,
      bandwidth: { low: 150, high: 150 },
    },
  });

  const page = await open();
  const preview = page.getByRole('region', { name: 'What your Mac can do' });
  await expect(preview.getByText('Apple M3 Pro')).toBeVisible();
  await expect(preview.getByLabel('Run time')).toBeHidden();
  const localChoice = page.getByRole('button', { name: /^Download a model/ });
  const [previewBox, localBox] = await Promise.all([
    preview.boundingBox(),
    localChoice.boundingBox(),
  ]);
  if (!previewBox || !localBox) throw new Error('Missing onboarding columns');
  expect(previewBox.x).toBeGreaterThan(localBox.x + localBox.width);
  expect(Math.abs(previewBox.y - localBox.y)).toBeLessThanOrEqual(2);
  const total = preview.getByTestId('overnight-tokens');
  await expect(total).toHaveText('About 1.2 million output tokens');
  await expect(preview.getByText('About $15.90 a night')).toBeVisible();
  await expect(
    preview.getByText('Claude Sonnet 5.6 or GPT-6.2 Sol'),
  ).toBeVisible();

  const details = preview.getByText('Estimate details', { exact: true });
  await details.press('Enter');
  const duration = preview.getByLabel('Run time');
  const model = preview.getByLabel('Reference model');
  await expect(duration).toHaveValue('10');
  await expect(model).toHaveValue('qwen4-35b');
  await expect(preview.getByText(/32.4–34 output tokens\/sec/)).toBeVisible();
  const breakdown = preview.getByRole('table', { name: 'API cost breakdown' });
  await expect(breakdown.getByRole('row', { name: /^Output/ })).toContainText(
    '1,195,200',
  );
  await expect(
    breakdown.getByRole('row', { name: /^Uncached input/ }),
  ).toContainText('1,434,240');
  await expect(
    breakdown.getByRole('row', { name: /^Cache reads/ }),
  ).toContainText('1,792,800');
  await expect(
    breakdown.getByRole('row', { name: /^Cache writes/ }),
  ).toContainText('358,560');
  await expect(breakdown.getByRole('row', { name: /^Total/ })).toContainText(
    '4,780,800',
  );

  const cacheReads = preview.getByRole('spinbutton', { name: 'Cache reads' });
  await cacheReads.fill('0');
  await expect(preview.getByText('About $15.72 a night')).toBeVisible();
  await cacheReads.fill('-1');
  await expect(cacheReads).toHaveAttribute('aria-invalid', 'true');
  await expect(breakdown).toHaveCount(0);
  await cacheReads.fill('1.5');
  await expect(preview.getByText('About $15.90 a night')).toBeVisible();

  await duration.fill('5');
  await expect(total).toHaveText('About 600 thousand output tokens');
  await expect(preview.getByText('About $7.95 per run')).toBeVisible();
  await duration.fill('10');
  await duration.press('ArrowDown');
  await expect(duration).toHaveValue('9');
  await duration.press('ArrowUp');
  await expect(duration).toHaveValue('10');

  await model.selectOption('397b');
  await expect(preview.getByText('Needs more memory')).toBeVisible();
  await expect(total).toHaveCount(0);
  await expect(preview.getByText('API cost · example workload')).toHaveCount(0);
  await details.press('Enter');
  await expect(model).toBeHidden();

  await page.setViewportSize({ width: 760, height: 480 });
  const download = page.getByRole('button', { name: 'Download Big model' });
  await download.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Download' })).toBeVisible();
});

test('onboarding can use a measured rate for a chip without bandwidth data', async ({
  night,
  open,
}) => {
  const list = night.model.list;
  night.model.list = async () => ({
    ...(await list()),
    hardware: {
      chip: 'Unlisted Apple chip',
      memoryBytes: 512 * 2 ** 30,
      unifiedMemory: true,
      bandwidth: null,
    },
  });
  const page = await open();
  const preview = page.getByRole('region', { name: 'What your Mac can do' });
  await preview.getByText('Estimate details', { exact: true }).click();
  const total = preview.getByTestId('overnight-tokens');
  const models = preview.getByLabel('Reference model');
  const rate = preview.getByLabel('Measured output tokens per second');
  await expect(models).toHaveValue('397b');
  await expect(total).toHaveCount(0);
  await rate.fill('25');
  await expect(total).toHaveText('About 900 thousand output tokens');
  await expect(preview.getByText('API cost · example workload')).toHaveCount(0);
  const hours = preview.getByLabel('Run time');
  await hours.fill('0');
  await expect(hours).toHaveAttribute('aria-invalid', 'true');
  await expect(total).toHaveCount(0);
  await hours.fill('10');
  await models.selectOption('4b');
  await expect(rate).toHaveValue('');
  await expect(total).toHaveCount(0);
  await models.selectOption('397b');
  await expect(total).toHaveText('About 900 thousand output tokens');
});
