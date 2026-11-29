import { useId } from 'react';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import { defaultValue, isNumber, parameterError, sliderStep } from '../processorParameters';

const MAX_TEXT_LENGTH = 4096;

function NumberSlider({ parameter, step, value, onChange, error, helperText }) {
    const number = value.trim() === '' || error ? Number(defaultValue(parameter)) : Number(value);
    return (
        <div>
            <div className="plugin-parameter-label">{parameter.label}</div>
            <div className="plugin-parameter-slider">
                <Slider
                    size="small"
                    aria-label={parameter.label}
                    min={parameter.min}
                    max={parameter.max}
                    step={step}
                    value={number}
                    onChange={(_event, next) => onChange(String(next))} />
                <TextField
                    size="small"
                    value={value}
                    placeholder={defaultValue(parameter)}
                    error={!!error}
                    onChange={e => onChange(e.target.value)}
                    slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': `${parameter.label} value` } }} />
            </div>
            {helperText && <FormHelperText error={!!error}>{helperText}</FormHelperText>}
        </div>
    );
}

function ParameterInput({ parameter, value, onChange }) {
    const id = useId();
    const error = parameterError(parameter, value);
    const helperText = error ?? parameter.description;
    const step = sliderStep(parameter);

    if (step !== null) {
        return <NumberSlider {...{ parameter, step, value, onChange, error, helperText }} />;
    }

    if (parameter.type === 'PARAMETER_TYPE_BOOLEAN') {
        return (
            <div>
                <FormControlLabel
                    label={parameter.label}
                    control={(
                        <Checkbox
                            size="small"
                            checked={value === 'true'}
                            onChange={e => onChange(String(e.target.checked))} />
                    )} />
                {helperText && <FormHelperText sx={{ mt: 0 }}>{helperText}</FormHelperText>}
            </div>
        );
    }

    if (parameter.type === 'PARAMETER_TYPE_COLOR') {
        return (
            <div>
                <label className="plugin-parameter-color" htmlFor={id}>
                    <input id={id} type="color" value={value} onChange={e => onChange(e.target.value)} />
                    {parameter.label}
                </label>
                {helperText && <FormHelperText>{helperText}</FormHelperText>}
            </div>
        );
    }

    const choice = parameter.type === 'PARAMETER_TYPE_CHOICE';
    const number = isNumber(parameter);
    return (
        <TextField
            id={id}
            size="small"
            fullWidth
            select={choice}
            label={parameter.label}
            value={value}
            placeholder={number ? defaultValue(parameter) : undefined}
            error={!!error}
            helperText={helperText}
            onChange={e => onChange(e.target.value)}
            slotProps={choice ? undefined : {
                htmlInput: { maxLength: MAX_TEXT_LENGTH, inputMode: number ? 'decimal' : undefined },
            }}>
            {choice && parameter.choices.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
        </TextField>
    );
}

/** The inputs a processor declares. */
export default function ProcessorParameters({ processor, values, edited, onChange, onReset }) {
    return (
        <div className="plugin-parameters" role="group" aria-label={`${processor.name} settings`}>
            {processor.parameters.map(parameter => (
                <ParameterInput
                    key={parameter.key}
                    parameter={parameter}
                    value={values[parameter.key]}
                    onChange={value => onChange(parameter.key, value)} />
            ))}
            {edited && <Button size="small" onClick={onReset}>Reset to defaults</Button>}
        </div>
    );
}
