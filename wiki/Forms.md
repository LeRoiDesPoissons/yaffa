

## Async Validators, `FormArray`, `submitted`, & Schema Adapters

```ts
import { Form, FormField, FormArray, zodValidator, valibotValidator } from '@leroidespoissons/yaffa/forms';

// Async validator
const username = new FormField('', [], [
  async (val) => (val === 'taken' ? { taken: true } : null)
]);
await username.validateAsync();

// Dynamic FormArray
const tags = new FormArray([new FormField('yaffa')]);
tags.push(new FormField('v2'));
tags.removeAt(0);

// Submitted state
const form = new Form({ username });
form.markAsSubmitted();
console.log(form.submitted); // true

// Zod / Valibot adapters
const email = new FormField('', [zodValidator(emailSchema)]);
```
