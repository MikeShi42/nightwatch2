import type { ModelList } from '@nightwatch/shared';
import { useId, useState } from 'react';
import {
  apiInputRates,
  estimateApiWorkload,
  exampleApiInputMix,
  gib,
  memoryNeeded,
  overnightModels,
  overnightRate,
  qwen4ApiComparison,
  qwen4Reference,
  smallestOvernightModel,
  validApiInputRatio,
  type ApiInputMix,
  type OvernightRate,
} from './overnight-estimate.ts';
import './overnight-capacity.css';

const tokens = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  compactDisplay: 'long',
  maximumSignificantDigits: 2,
});
const decimal = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const tokenCount = new Intl.NumberFormat('en-US');

const { openai, claude } = qwen4ApiComparison;

export function OvernightCapacity({
  memory,
  hardware,
}: Pick<ModelList, 'memory' | 'hardware'>) {
  const heading = useId();
  const runHint = useId();
  const rateHint = useId();
  const rateInput = useId();
  const [selected, setSelected] = useState('');
  const [duration, setDuration] = useState('10');
  const [apiInputMix, setApiInputMix] = useState(exampleApiInputMix);
  const [observedRates, setObservedRates] = useState<Record<string, string>>(
    {},
  );
  const memoryGB = hardware ? hardware.memoryBytes / gib : memory;
  const fits = overnightModels.find(
    model =>
      memoryNeeded(model) <= memoryGB &&
      (model.id !== qwen4Reference.id ||
        (hardware?.unifiedMemory && hardware.bandwidth)),
  );
  const model =
    overnightModels.find(({ id }) => id === selected) ??
    fits ??
    smallestOvernightModel;
  const tooLarge = memoryNeeded(model) > memoryGB;
  const estimated = overnightRate(model, hardware);
  const hours = Number(duration);
  const validHours = Number.isInteger(hours) && hours >= 1 && hours <= 72;
  const measured = observedRates[model.id] ?? '';
  const tokensPerSecond = Number(measured);
  const validRate = tokensPerSecond >= 0.1 && tokensPerSecond <= 10_000;
  const observed: OvernightRate | null = validRate
    ? { kind: 'measured', low: tokensPerSecond, high: tokensPerSecond }
    : null;
  const rate = tooLarge ? null : (estimated ?? observed);
  const output =
    rate && validHours ? ((rate.low + rate.high) / 2) * hours * 3600 : null;
  const showApi = model.id === qwen4Reference.id && output !== null;
  const workload = showApi ? estimateApiWorkload(output, apiInputMix) : null;
  const price = workload?.totalCost;
  const span = hours === 10 ? 'a night' : 'per run';
  const priceLabel =
    price === undefined
      ? 'Check the input mix'
      : price < 0.01
        ? `Less than $0.01 ${span}`
        : `About ${dollars.format(price)} ${span}`;

  return (
    <section className="overnight-capacity" aria-labelledby={heading}>
      <h2 id={heading}>What your Mac can do</h2>
      <dl className="overnight-summary" aria-live="polite">
        <div>
          <dt>
            {hours === 10
              ? 'Every night · 10 hours'
              : validHours
                ? `${hours}-hour run`
                : 'Run time'}
          </dt>
          <dd>
            {tooLarge ? (
              <>
                <strong>Needs more memory</strong>
                <p>
                  Plan for about {Math.ceil(memoryNeeded(model))} GB to run this
                  model locally.
                </p>
              </>
            ) : output !== null ? (
              <strong data-testid="overnight-tokens">
                About {tokens.format(output)} output tokens
              </strong>
            ) : (
              <strong>
                {validHours ? 'Add a measured rate' : 'Enter a run time'}
              </strong>
            )}
          </dd>
        </div>
        {showApi && (
          <div>
            <dt>API cost · example workload</dt>
            <dd>
              <strong>{priceLabel}</strong>
              <p>
                {claude.name} or {openai.name}
              </p>
            </dd>
          </div>
        )}
      </dl>
      <p className="overnight-reference">
        {model.name} ·{' '}
        {hardware?.chip && (
          <>
            <span>{hardware.chip}</span> ·{' '}
          </>
        )}
        {decimal.format(memoryGB)} GB{' '}
        {hardware?.unifiedMemory ? 'unified memory' : 'RAM'}
      </p>
      <details className="overnight-method">
        <summary>Estimate details</summary>
        <div className="overnight-inputs">
          <label>
            <span>Reference model</span>
            <select
              value={model.id}
              onChange={event => {
                setSelected(event.target.value);
              }}
            >
              {overnightModels.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Run time</span>
            <span className="overnight-duration">
              <input
                type="number"
                min="1"
                max="72"
                step="1"
                value={duration}
                aria-describedby={validHours ? undefined : runHint}
                aria-invalid={!validHours}
                onChange={event => {
                  setDuration(event.target.value);
                }}
              />
              <span aria-hidden="true">hr</span>
            </span>
          </label>
        </div>
        {!validHours && (
          <p id={runHint}>Enter a whole number from 1 to 72 hours.</p>
        )}
        {!tooLarge && !estimated && (
          <div className="overnight-manual">
            <label htmlFor={rateInput}>Measured output tokens per second</label>
            <input
              id={rateInput}
              type="number"
              min="0.1"
              max="10000"
              step="any"
              value={measured}
              aria-describedby={rateHint}
              aria-invalid={measured !== '' && !validRate}
              onChange={event => {
                setObservedRates({
                  ...observedRates,
                  [model.id]: event.target.value,
                });
              }}
            />
            <small id={rateHint}>
              {measured !== '' && !validRate
                ? 'Enter a rate between 0.1 and 10,000 output tokens per second.'
                : 'Enter a rate measured on your Mac for this model.'}
            </small>
          </div>
        )}
        {rate && (
          <>
            <RateDetails rate={rate} />
            <p>
              The estimate multiplies the midpoint of the generation rate by the
              run time.
            </p>
          </>
        )}
        {showApi && (
          <ApiCostDetails
            mix={apiInputMix}
            setMix={setApiInputMix}
            workload={workload}
          />
        )}
      </details>
    </section>
  );
}

function ApiCostDetails({
  mix,
  setMix,
  workload,
}: {
  mix: ApiInputMix;
  setMix: (mix: ApiInputMix) => void;
  workload: ReturnType<typeof estimateApiWorkload>;
}) {
  const invalidMix = useId();

  return (
    <>
      <p>
        The API estimate adds this example input mix to the projected output.
        Processing prompts takes time out of local generation.
      </p>
      <fieldset className="overnight-api-mix">
        <legend>Input tokens per output token</legend>
        {apiInputRates.map(({ id, label }) => {
          const invalid = !validApiInputRatio(mix[id]);
          return (
            <label key={id}>
              <span>{label}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={mix[id]}
                aria-invalid={invalid}
                aria-describedby={invalid ? invalidMix : undefined}
                onChange={event => {
                  setMix({ ...mix, [id]: event.target.value });
                }}
              />
            </label>
          );
        })}
      </fieldset>
      {workload ? (
        <table
          className="overnight-api-breakdown"
          aria-label="API cost breakdown"
        >
          <thead>
            <tr>
              <th scope="col">Token type</th>
              <th scope="col">Count</th>
              <th scope="col">Cost</th>
            </tr>
          </thead>
          <tbody>
            {workload.rows.map(row => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{tokenCount.format(row.tokens)}</td>
                <td>{dollars.format(row.cost)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{tokenCount.format(workload.totalTokens)}</td>
              <td>{dollars.format(workload.totalCost)}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <p id={invalidMix}>
          Enter a number of zero or more for each input category.
        </p>
      )}
      <p>
        Standard short-context rates use 5-minute cache writes for{' '}
        <ExternalLink href={claude.pricing}>{claude.name}</ExternalLink> and
        30-minute writes for{' '}
        <ExternalLink href={openai.pricing}>{openai.name}</ExternalLink>. Tool
        charges are separate.
      </p>
    </>
  );
}

function RateDetails({ rate }: { rate: OvernightRate }) {
  const from = decimal.format(rate.low);
  const to = decimal.format(rate.high);
  return (
    <p>
      {from === to ? from : `${from}–${to}`} output tokens/sec.{' '}
      {rate.kind === 'benchmark' && (
        <>
          Based on an{' '}
          <ExternalLink href={rate.source}>oMLX benchmark</ExternalLink> for
          this chip and memory.
        </>
      )}
      {rate.kind === 'extrapolated' && (
        <>
          Scaled by memory bandwidth from an{' '}
          <ExternalLink href={rate.source}>oMLX benchmark</ExternalLink>.
        </>
      )}
      {rate.kind === 'bandwidth' &&
        'Estimated from memory bandwidth and active weights.'}
      {rate.kind === 'measured' && 'Based on your measured rate.'} Assumes
      continuous generation while your Mac is awake.
    </p>
  );
}

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
