// The inputs a processor declares (ProcessorParameter in the proto). Values are strings, as on the wire.
// Core checks them as well; checking here only tells the user sooner.

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const MAX_INT = 2 ** 31 - 1;
const MAX_SLIDER_STEPS = 1000;

export const isNumber = ({ type }) => type === 'PARAMETER_TYPE_INTEGER' || type === 'PARAMETER_TYPE_DOUBLE';

// Core writes 2 as "2.0"
export const defaultValue = (parameter) =>
  (isNumber(parameter) ? String(Number(parameter.default_value)) : parameter.default_value);

/** The value of every declared parameter: the user's, or else its default. */
export const parameterValues = (parameters, edited = {}) =>
  Object.fromEntries(parameters.map((parameter) => [parameter.key, edited[parameter.key] ?? defaultValue(parameter)]));

/** What is wrong with a value, or null. A cleared number is fine: Core uses its default. */
export function parameterError(parameter, value) {
  if (!isNumber(parameter)) return null;
  const text = value.trim();
  if (text === '') return null;

  const number = Number(text);
  if (parameter.type === 'PARAMETER_TYPE_INTEGER') {
    if (!INTEGER.test(text) || number > MAX_INT || number < -MAX_INT - 1) return 'Enter a whole number';
  } else if (!DECIMAL.test(text) || !Number.isFinite(number)) {
    return 'Enter a number';
  }

  const { min, max } = parameter;
  if (!(number < min) && !(number > max)) return null; // unset limits are undefined
  if (max === undefined) return `Must be at least ${min}`;
  return min === undefined ? `Must be at most ${max}` : `Must be between ${min} and ${max}`;
}

/** The step of a slider for this parameter, or null if a slider would be of no use. */
export function sliderStep(parameter) {
  const { min, max } = parameter;
  if (!isNumber(parameter) || min === undefined || max === undefined || min >= max) return null;
  if (parameter.type === 'PARAMETER_TYPE_INTEGER') return max - min <= MAX_SLIDER_STEPS ? 1 : null;
  return Number(`1e${Math.round(Math.log10((max - min) / 100))}`);
}
