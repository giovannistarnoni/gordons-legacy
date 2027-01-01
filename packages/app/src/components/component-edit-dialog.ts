import { checkProjectile, checkPropellant, type Projectile, type Propellant } from '@gordons-legacy/formats';
import { html, LitElement, nothing } from 'lit';
import type { ComponentEntry } from '../state/components.ts';
import { displayUnit, formatEditable, parseNumber, type QuantityKind } from '../units/units.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-component-edit-dialog>`: one form to edit a powder or a projectile of the user's own.
 * Published entries never reach it directly: the browser opens it on a copy saved as the user's
 * own, so the catalogue stays untouched. Values are entered in the user's display units and
 * converted to SI; the rebuilt entry is checked against its format before it is dispatched as
 * `save-component`, and a value that does not check keeps the form open with an error.
 */
export class ComponentEditDialog extends LitElement {
  static override properties = {
    open: { attribute: false },
    draft: { attribute: false },
    context: { attribute: false },
    invalid: { state: true },
    baseShape: { state: true },
  };

  declare open: boolean;
  /** The entry being edited; only powders and projectiles, always the user's own. */
  declare draft: ComponentEntry | undefined;
  declare context: UiContext;
  declare invalid: boolean;
  /** The projectile base shape the form shows; follows the draft when it opens. */
  declare baseShape: string;

  constructor() {
    super();
    this.open = false;
    this.draft = undefined;
    this.invalid = false;
    this.baseShape = 'flat';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open && this.draft?.kind === 'projectile') {
      this.baseShape = this.draft.value.base.shape;
      this.invalid = false;
    }
    if (changed.has('open') && this.open && this.draft?.kind === 'propellant') this.invalid = false;
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) dialog?.showModal();
    if (!this.open && dialog?.open) dialog.close();
  }

  private close = (): void => {
    this.querySelector('dialog')?.close();
    this.dispatchEvent(new Event('close'));
  };

  private shown(kind: QuantityKind, si: number | undefined): string {
    if (si === undefined) return '';
    const unit = displayUnit(kind, this.context.units);
    return formatEditable(unit.fromSi(si), unit.decimals);
  }

  private field(kind: QuantityKind, name: string, label: string, si: number | undefined): unknown {
    const unit = displayUnit(kind, this.context.units);
    return html`<label>${label}
      <input name=${name} type="text" inputmode="decimal" .value=${this.shown(kind, si)} />
      <span class="unit">${unit.symbol}</span></label>`;
  }

  private plain(name: string, label: string, value: number | string): unknown {
    return html`<label>${label}
      <input name=${name} type="text" inputmode="decimal" .value=${String(value)} /></label>`;
  }

  private text(name: string, label: string, value: string): unknown {
    return html`<label>${label}
      <input name=${name} type="text" .value=${value} /></label>`;
  }

  private save = (event: SubmitEvent): void => {
    event.preventDefault();
    const draft = this.draft;
    if (!draft || draft.kind === 'caliber') return;
    const form = event.target as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value.trim();
    const number = (name: string, kind?: QuantityKind): number | undefined => {
      const parsed = parseNumber(value(name));
      if (parsed === undefined) return undefined;
      return kind ? displayUnit(kind, this.context.units).toSi(parsed) : parsed;
    };
    const optional = (name: string, kind?: QuantityKind): { present: boolean; number: number | undefined } => ({
      present: value(name) !== '',
      number: value(name) === '' ? undefined : number(name, kind),
    });

    if (draft.kind === 'propellant') {
      const propellant: Propellant = structuredClone(draft.value);
      propellant.maker = value('maker');
      propellant.product = value('product');
      propellant.lot = value('lot');
      const heat = number('heatOfExplosion', 'specificEnergy');
      const ratio = number('heatCapacityRatio');
      const covolume = number('covolume', 'specificVolume');
      const grain = number('grainDensity', 'density');
      const bulk = number('bulkDensity', 'density');
      const burn = number('vivacity');
      const a0 = number('a0');
      const a1 = number('a1');
      const z1 = number('z1');
      const z2 = number('z2');
      const cold = number('coldTemperatureCoefficient');
      const hot = number('hotTemperatureCoefficient');
      if ([heat, ratio, covolume, grain, bulk, burn, a0, a1, z1, z2, cold, hot].some((entry) => entry === undefined)) {
        this.invalid = true;
        return;
      }
      propellant.heatOfExplosion = heat!;
      propellant.heatCapacityRatio = ratio!;
      propellant.covolume = covolume!;
      propellant.grainDensity = grain!;
      propellant.bulkDensity = bulk!;
      propellant.burnModel = {
        ...propellant.burnModel,
        vivacity: burn!,
        a0: a0!,
        a1: a1!,
        z1: z1!,
        z2: z2!,
        coldTemperatureCoefficient: cold!,
        hotTemperatureCoefficient: hot!,
      };
      const checked = checkPropellant(propellant);
      if (!checked.ok) {
        this.invalid = true;
        return;
      }
      this.dispatchEvent(new CustomEvent('save-component', { detail: { ...draft, value: checked.value }, bubbles: true }));
      this.close();
      return;
    }

    const projectile: Projectile = structuredClone(draft.value);
    projectile.name = value('name');
    projectile.maker = value('maker');
    projectile.product = value('product');
    projectile.lot = value('lot');
    const nominal = value('nominalCaliber');
    if (nominal === '') delete projectile.nominalCaliber;
    else projectile.nominalCaliber = nominal;
    const diameter = number('diameter', 'length');
    const mass = number('mass', 'projectileMass');
    const length = number('length', 'length');
    const start = number('shotStartPressure', 'pressure');
    if ([diameter, mass, length, start].some((entry) => entry === undefined)) {
      this.invalid = true;
      return;
    }
    projectile.diameter = diameter!;
    projectile.mass = mass!;
    projectile.length = length!;
    projectile.shotStartPressure = start!;
    const bc1 = optional('ballisticCoefficientG1', 'ballisticCoefficient');
    const bc7 = optional('ballisticCoefficientG7', 'ballisticCoefficient');
    const maxSeating = optional('maxSeatingDepth', 'length');
    const resistance = optional('boreResistanceAdjustment', 'pressure');
    if ((bc1.present && bc1.number === undefined) || (bc7.present && bc7.number === undefined)
      || (maxSeating.present && maxSeating.number === undefined) || (resistance.present && resistance.number === undefined)) {
      this.invalid = true;
      return;
    }
    if (bc1.present) projectile.ballisticCoefficientG1 = bc1.number!;
    else delete projectile.ballisticCoefficientG1;
    if (bc7.present) projectile.ballisticCoefficientG7 = bc7.number!;
    else delete projectile.ballisticCoefficientG7;
    if (maxSeating.present) projectile.maxSeatingDepth = maxSeating.number!;
    else delete projectile.maxSeatingDepth;
    if (resistance.present) projectile.boreResistanceAdjustment = resistance.number!;
    else delete projectile.boreResistanceAdjustment;
    projectile.ubcsCode = value('ubcsCode');
    const material = value('material');
    if (material === '') delete projectile.material;
    else projectile.material = material;
    const shape = value('baseShape') as Projectile['base']['shape'];
    if (shape === 'flat') {
      projectile.base = { shape: 'flat' };
    } else {
      const baseLength = number('baseLength', 'length');
      const diameterA = number('baseDiameterA', 'length');
      const diameterB = number('baseDiameterB', 'length');
      if ([baseLength, diameterA, diameterB].some((entry) => entry === undefined)) {
        this.invalid = true;
        return;
      }
      projectile.base = { shape, length: baseLength!, diameterA: diameterA!, diameterB: diameterB! };
    }
    const checked = checkProjectile(projectile);
    if (!checked.ok) {
      this.invalid = true;
      return;
    }
    this.dispatchEvent(new CustomEvent('save-component', { detail: { ...draft, value: checked.value }, bubbles: true }));
    this.close();
  };

  protected override render() {
    const { t } = this.context;
    const draft = this.draft;
    if (!draft || draft.kind === 'caliber') return html`<dialog class="component-edit-dialog"></dialog>`;
    const title = draft.kind === 'propellant'
      ? `${draft.value.maker} ${draft.value.product}`.trim()
      : draft.value.name;
    return html`
      <dialog class="component-edit-dialog" aria-labelledby="component-edit-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="component-edit-heading" tabindex="-1">${t('components.browser.edit', { name: title })}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <form @submit=${this.save}>
          ${draft.kind === 'propellant' ? this.renderPowder(draft.value) : this.renderProjectile(draft.value)}
          ${this.invalid ? html`<p class="error" role="alert">${t('components.browser.invalid')}</p>` : nothing}
          <div class="dialog-actions">
            <button type="button" @click=${this.close}>${t('choice.cancel')}</button>
            <span class="spacer"></span>
            <button type="submit">${t('settings.save')}</button>
          </div>
        </form>
      </dialog>`;
  }

  private renderPowder(value: Propellant) {
    const { t } = this.context;
    return html`
      ${this.text('maker', t('field.maker'), value.maker)}
      ${this.text('product', t('field.product'), value.product)}
      ${this.text('lot', t('field.lot'), value.lot)}
      ${this.field('specificEnergy', 'heatOfExplosion', t('field.heatOfExplosion'), value.heatOfExplosion)}
      ${this.plain('heatCapacityRatio', t('field.heatCapacityRatio'), value.heatCapacityRatio)}
      ${this.field('specificVolume', 'covolume', t('field.covolume'), value.covolume)}
      ${this.field('density', 'grainDensity', t('field.grainDensity'), value.grainDensity)}
      ${this.field('density', 'bulkDensity', t('field.bulkDensity'), value.bulkDensity)}
      ${this.plain('vivacity', t('field.vivacity'), value.burnModel.vivacity)}
      ${this.plain('a0', t('field.a0'), value.burnModel.a0)}
      ${this.plain('a1', t('field.a1'), value.burnModel.a1)}
      ${this.plain('z1', t('field.z1'), value.burnModel.z1)}
      ${this.plain('z2', t('field.z2'), value.burnModel.z2)}
      ${this.plain('coldTemperatureCoefficient', t('field.coldTemperatureCoefficient'), value.burnModel.coldTemperatureCoefficient)}
      ${this.plain('hotTemperatureCoefficient', t('field.hotTemperatureCoefficient'), value.burnModel.hotTemperatureCoefficient)}`;
  }

  private renderProjectile(value: Projectile) {
    const { t } = this.context;
    const base = value.base;
    return html`
      ${this.text('name', t('field.name'), value.name)}
      ${this.text('maker', t('field.maker'), value.maker)}
      ${this.text('product', t('field.product'), value.product)}
      ${this.text('lot', t('field.lot'), value.lot)}
      ${this.text('nominalCaliber', t('field.nominalCaliber'), value.nominalCaliber ?? '')}
      ${this.field('length', 'diameter', t('field.diameter'), value.diameter)}
      ${this.field('projectileMass', 'mass', t('field.mass'), value.mass)}
      ${this.field('length', 'length', t('field.length'), value.length)}
      ${this.field('pressure', 'shotStartPressure', t('field.shotStartPressure'), value.shotStartPressure)}
      <label>${t('field.base')}
        <select name="baseShape" @change=${(event: Event) => (this.baseShape = (event.target as HTMLSelectElement).value)}>
          <option value="flat" ?selected=${this.baseShape === 'flat'}>${t('base.flat')}</option>
          <option value="boattail" ?selected=${this.baseShape === 'boattail'}>${t('base.boattail')}</option>
          <option value="hollow" ?selected=${this.baseShape === 'hollow'}>${t('base.hollow')}</option>
          <option value="hollow-round" ?selected=${this.baseShape === 'hollow-round'}>${t('base.hollow-round')}</option>
        </select></label>
      ${this.baseShape === 'flat' ? nothing : html`
        ${this.field('length', 'baseLength', t('field.baseLength'), base.shape === 'flat' ? undefined : base.length)}
        ${this.field('length', 'baseDiameterA', t('field.baseDiameterA'), base.shape === 'flat' ? undefined : base.diameterA)}
        ${this.field('length', 'baseDiameterB', t('field.baseDiameterB'), base.shape === 'flat' ? undefined : base.diameterB)}`}
      ${this.field('ballisticCoefficient', 'ballisticCoefficientG1', 'BC G1', value.ballisticCoefficientG1)}
      ${this.field('ballisticCoefficient', 'ballisticCoefficientG7', 'BC G7', value.ballisticCoefficientG7)}
      ${this.text('ubcsCode', t('field.ubcsCode'), value.ubcsCode)}
      ${this.text('material', t('field.material'), value.material ?? '')}
      ${this.field('length', 'maxSeatingDepth', t('field.maxSeatingDepth'), value.maxSeatingDepth)}
      ${this.field('pressure', 'boreResistanceAdjustment', t('field.boreResistance'), value.boreResistanceAdjustment)}`;
  }
}

customElements.define('gl-component-edit-dialog', ComponentEditDialog);
