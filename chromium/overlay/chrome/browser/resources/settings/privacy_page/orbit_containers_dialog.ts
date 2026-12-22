// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

/**
 * @fileoverview 'settings-orbit-containers-dialog' is Settings > Privacy and
 * security > Containers: the list, with a form to add or change one.
 */
import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_dialog/cr_dialog.js';
import 'chrome://resources/cr_elements/cr_icon_button/cr_icon_button.js';
import 'chrome://resources/cr_elements/cr_input/cr_input.js';

import type {CrDialogElement} from 'chrome://resources/cr_elements/cr_dialog/cr_dialog.js';
import {sendWithPromise} from 'chrome://resources/js/cr.js';
import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {loadTimeData} from '../i18n_setup.js';

import {getCss} from './orbit_containers_dialog.css.js';
import {getHtml} from './orbit_containers_dialog.html.js';

export interface Container {
  id: string;
  name: string;
  color: string;
}

export interface Choice {
  text: string;
  color: string;
}

const MAX_CONTAINERS = 50;

const COLORS: Choice[] = [
  {text: 'orbitContainersBlue', color: 'blue'},
  {text: 'orbitContainersTeal', color: 'teal'},
  {text: 'orbitContainersGreen', color: 'green'},
  {text: 'orbitContainersYellow', color: 'yellow'},
  {text: 'orbitContainersOrange', color: 'orange'},
  {text: 'orbitContainersRed', color: 'red'},
  {text: 'orbitContainersPink', color: 'pink'},
  {text: 'orbitContainersPurple', color: 'purple'},
];

/** Offered while there are no containers. */
const EXAMPLES: Choice[] = [
  {text: 'orbitContainersPersonal', color: 'blue'},
  {text: 'orbitContainersWork', color: 'orange'},
  {text: 'orbitContainersBanking', color: 'green'},
  {text: 'orbitContainersShopping', color: 'pink'},
];

export interface SettingsOrbitContainersDialogElement {
  $: {
    dialog: CrDialogElement,
  };
}

export class SettingsOrbitContainersDialogElement extends CrLitElement {
  static get is() {
    return 'settings-orbit-containers-dialog';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      containers_: {type: Array},
      loaded_: {type: Boolean},
      form_: {type: Object},
      deleting_: {type: String},
      clearing_: {type: Boolean},
      status_: {type: String},
    };
  }

  protected accessor containers_: Container[] = [];
  private accessor loaded_: boolean = false;
  /** The container being added or changed. */
  protected accessor form_: Container|null = null;
  /** The container that waits for a yes before it is deleted. */
  private accessor deleting_: string = '';
  protected accessor clearing_: boolean = false;
  protected accessor status_: string = '';

  override connectedCallback() {
    super.connectedCallback();
    this.$.dialog.showModal();
    sendWithPromise<Container[]>('orbitGetContainers').then(containers => {
      this.containers_ = containers;
      this.loaded_ = true;
    });
  }

  protected isEmpty_(): boolean {
    return this.loaded_ && this.containers_.length === 0;
  }

  protected isFull_(): boolean {
    return !this.loaded_ || this.containers_.length >= MAX_CONTAINERS;
  }

  protected examples_(): Choice[] {
    return this.isEmpty_() ? EXAMPLES : [];
  }

  protected colors_(): Choice[] {
    return COLORS;
  }

  protected text_(choice: Choice): string {
    return loadTimeData.getString(choice.text);
  }

  protected isDeleting_(container: Container): boolean {
    return this.deleting_ === container.id;
  }

  protected isNew_(): boolean {
    return !this.form_?.id;
  }

  private isColor_(choice: Choice): boolean {
    return this.form_?.color === choice.color;
  }

  protected checked_(choice: Choice): string {
    return String(this.isColor_(choice));
  }

  protected colorTabIndex_(choice: Choice): number {
    return this.isColor_(choice) ? 0 : -1;
  }

  protected cannotSave_(): boolean {
    return !this.form_?.name.trim();
  }

  protected openLabel_(container: Container): string {
    return loadTimeData.getStringF('orbitContainersOpenIn', container.name);
  }

  protected editLabel_(container: Container): string {
    return loadTimeData.getStringF('orbitContainersEdit', container.name);
  }

  protected deleteLabel_(container: Container): string {
    return loadTimeData.getStringF('orbitContainersDelete', container.name);
  }

  protected deleteQuestion_(container: Container): string {
    return loadTimeData.getStringF('orbitContainersDeleteSure', container.name);
  }

  protected async onExampleClick_(e: Event) {
    const {name, color} = (e.currentTarget as HTMLElement).dataset;
    await this.save_({id: '', name: name!, color: color!});
    this.focusOn_('#add');
  }

  protected onAddClick_() {
    const used = this.containers_.map(container => container.color);
    const free = COLORS.find(({color}) => !used.includes(color));
    this.showForm_({id: '', name: '', color: (free || COLORS[0]!).color});
  }

  protected onEditClick_(e: Event) {
    const container = this.containerOf_(e);
    if (container) {
      this.showForm_({...container});
    }
  }

  protected onOpenClick_(e: Event) {
    const container = this.containerOf_(e);
    if (container) {
      chrome.send('orbitOpenContainer', [container.id]);
      this.$.dialog.close();
    }
  }

  protected onNameValueChanged_(e: CustomEvent<{value: string}>) {
    if (this.form_) {
      this.form_ = {...this.form_, name: e.detail.value};
    }
  }

  protected onNameKeydown_(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.isComposing && !this.cannotSave_()) {
      e.preventDefault();
      e.stopPropagation();
      this.onSaveClick_();
    }
  }

  protected onColorClick_(e: Event) {
    this.setColor_((e.currentTarget as HTMLElement).dataset['color']!);
  }

  protected async onColorKeydown_(e: KeyboardEvent) {
    const next = getComputedStyle(this).direction === 'rtl' ? 'ArrowLeft' :
                                                             'ArrowRight';
    const step = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(
                     e.key) ?
        ([next, 'ArrowDown'].includes(e.key) ? 1 : -1) :
        0;
    if (!step || !this.form_) {
      return;
    }
    e.preventDefault();
    const at = COLORS.findIndex(choice => this.isColor_(choice));
    this.setColor_(COLORS.at((at + step) % COLORS.length)!.color);
    await this.updateComplete;
    this.focusOn_('.color[aria-checked="true"]');
  }

  protected async onSaveClick_() {
    const form = this.form_;
    if (!form) {
      return;
    }
    this.form_ = null;
    await this.save_(form);
    this.focusOn_('#add');
  }

  protected async onCancelClick_() {
    this.form_ = null;
    await this.updateComplete;
    this.focusOn_('#add');
  }

  protected async onClearClick_() {
    this.clearing_ = true;
    const done =
        await sendWithPromise<boolean>('orbitClearContainer', this.form_!.id);
    this.clearing_ = false;
    this.status_ = loadTimeData.getString(
        done ? 'orbitContainersCleared' : 'orbitContainersNotCleared');
  }

  protected async onDeleteClick_(e: Event) {
    this.status_ = '';
    this.deleting_ = this.containerOf_(e)?.id || '';
    await this.updateComplete;
    this.focusOn_('#keep');
  }

  protected async onKeepClick_() {
    const id = this.deleting_;
    this.deleting_ = '';
    await this.updateComplete;
    this.focusOn_(`.icon-delete-gray[data-id="${id}"]`);
  }

  protected async onDeleteSureClick_() {
    const id = this.deleting_;
    this.deleting_ = '';
    this.containers_ =
        await sendWithPromise<Container[]>('orbitDeleteContainer', id);
    this.status_ = loadTimeData.getString('orbitContainersDeleted');
    await this.updateComplete;
    this.focusOn_('#add');
  }

  protected onDoneClick_() {
    this.$.dialog.close();
  }

  private async showForm_(form: Container) {
    this.deleting_ = '';
    this.status_ = '';
    this.form_ = form;
    await this.updateComplete;
    this.focusOn_('#name');
  }

  private setColor_(color: string) {
    if (this.form_) {
      this.form_ = {...this.form_, color};
    }
  }

  private async save_({id, name, color}: Container) {
    this.containers_ = await sendWithPromise<Container[]>(
        'orbitSaveContainer', id, name, color);
    this.status_ = loadTimeData.getString('orbitContainersSaved');
    await this.updateComplete;
  }

  private containerOf_(e: Event): Container|undefined {
    const id = (e.currentTarget as HTMLElement).dataset['id'];
    return this.containers_.find(container => container.id === id);
  }

  private focusOn_(selector: string) {
    this.shadowRoot.querySelector<HTMLElement>(selector)?.focus();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-orbit-containers-dialog': SettingsOrbitContainersDialogElement;
  }
}

customElements.define(
    SettingsOrbitContainersDialogElement.is,
    SettingsOrbitContainersDialogElement);
