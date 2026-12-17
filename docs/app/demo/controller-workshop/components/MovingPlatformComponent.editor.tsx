import { FieldGroup, NumberField, SelectField, StringField, Vector3Field, type ComponentEditorProps } from 'react-three-game/editor';
import { platformOptions, type MovingPlatformProperties } from './MovingPlatformComponent';

export function MovingPlatformEditor({ properties, update }: ComponentEditorProps<MovingPlatformProperties>) {
    const fields = { values: properties, onChange: update };
    const triggered = properties.activation === 'event';
    return <FieldGroup>
        <Vector3Field name="offset" label="Offset (m)" {...fields} snap={.1} />
        <NumberField name="speed" label="Speed (m/s)" {...fields} min={.01} step={.1} />
        <SelectField name="activation" label="Activation" {...fields} options={[...platformOptions.activation]} />
        <SelectField name="playback" label="Playback" {...fields} options={[...platformOptions.playback]} />
        <SelectField name="easing" label="Easing" {...fields} options={[...platformOptions.easing]} />
        <details key={properties.activation} open={triggered}>
            <summary style={{ cursor: 'pointer', fontSize: 12 }}>Advanced</summary>
            <FieldGroup>
                {triggered && <>
                    <StringField name="eventName" label="Event name" {...fields} />
                    <StringField name="triggerEntityId" label="Trigger entity" placeholder="Any" {...fields} />
                </>}
                <NumberField name="startDelay" label="Start delay (s)" {...fields} min={0} step={.1} />
                {properties.playback !== 'once' && <>
                    <NumberField name="returnDelay" label="Return delay (s)" {...fields} min={0} step={.1} />
                    <NumberField name="returnDuration" label="Return duration (s)" {...fields} min={0} step={.1} />
                    <small>Set duration to 0 to match the outbound speed.</small>
                </>}
            </FieldGroup>
        </details>
    </FieldGroup>;
}
