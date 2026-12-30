# Reactive Forms (`@leroidespoissons/yaffa/forms`)

`@leroidespoissons/yaffa/forms` provides strongly typed `Form`, `FormField`, `FormArray`, `Validators`, async validators, and Zod/Valibot adapters that bind directly to inputs, checkboxes, and selects via `[formControl]`.

## Creating a Form

```typescript
import { Component } from '@leroidespoissons/yaffa/core';
import { Form, FormField, Validators } from '@leroidespoissons/yaffa/forms';

@Component({
  selector: 'signup-form',
  templateUrl: './signup-form.component.html'
})
export class SignupFormComponent {
  form = new Form({
    title: new FormField('', [Validators.required, Validators.minLength(3)]),
    email: new FormField('', [Validators.required, Validators.email]),
    subscribe: new FormField(false)
  });

  submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    console.log(this.form.value); // { title: string, email: string, subscribe: boolean }
    this.form.reset();
  }
}
```

## Binding in Templates (`[formControl]`)

```html
<input [formControl]="form.controls.title" placeholder="Task title" />
<p *if="form.controls.title.touched && form.controls.title.invalid" class="error">
  Please enter at least 3 characters.
</p>

<input type="checkbox" [formControl]="form.controls.subscribe" />
<button @click="submit" [disabled]="form.invalid">Submit</button>
```

`[formControl]` listens to `input`, `change`, and `blur` events AND subscribes to `FormField.onChange()`, so programmatic `setValue()`, `reset()`, and `markAllAsTouched()` automatically update the DOM.

## Built-in & Custom Validators

| Validator | Behavior |
| :--- | :--- |
| `Validators.required` | Rejects `null`, `undefined`, `NaN`, empty/whitespace strings, and empty arrays |
| `Validators.requiredTrue` | Requires the value to be strictly `true` (e.g. consent checkboxes) |
| `Validators.min(min)` | Checks numeric value `>= min` (skips empty values) |
| `Validators.max(max)` | Checks numeric value `<= max` (skips empty values) |
| `Validators.minLength(min)` | Checks string or array length `>= min` (skips empty values) |
| `Validators.maxLength(max)` | Checks string or array length `<= max` (skips empty values) |
| `Validators.pattern(regex)` | Tests `regex.test(String(value))` |
| `Validators.email` | Email format check |

Custom validators are plain functions returning `ValidationErrors | null`:

```typescript
import { ValidatorFn } from '@leroidespoissons/yaffa/forms';

const noSpaces: ValidatorFn = (value) =>
  typeof value === 'string' && value.includes(' ') ? { noSpaces: true } : null;
```

## Async Validators, `FormArray`, `patchValue`, `submitted`, & Schema Adapters

```typescript
import { Form, FormField, FormArray, zodValidator, valibotValidator } from '@leroidespoissons/yaffa/forms';

// Async validator (receives { http, signal } automatically)
const username = new FormField('', [], [
  async (val, { http, signal }) => {
    const res = await http.get<{ available: boolean }>(`/api/users/check?name=${encodeURIComponent(val)}`, { signal });
    return res.available ? null : { taken: true };
  }
]);
await username.validateAsync();

// Dynamic FormArray
const tags = new FormArray([new FormField('yaffa')]);
tags.push(new FormField('v3'));
tags.removeAt(0);

// Submitted state & partial updates
const form = new Form({ username, tags });
form.patchValue({ username: 'alice', tags: ['yaffa', 'v3'] });
form.markAsSubmitted();
if (await form.validateAsync() && form.valid) {
  console.log(form.submitted, form.value);
}

// Zod / Valibot schema adapters
const email = new FormField('', [zodValidator(emailSchema)]);
const handle = new FormField('', [valibotValidator(handleSchema)]);
```
