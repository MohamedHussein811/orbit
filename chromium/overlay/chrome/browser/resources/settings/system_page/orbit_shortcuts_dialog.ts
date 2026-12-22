// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

/**
 * @fileoverview 'settings-orbit-shortcuts-dialog' is Settings > System >
 * Keyboard shortcuts: every command with its shortcuts, to add, remove or put
 * back.
 */
import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_dialog/cr_dialog.js';
import 'chrome://resources/cr_elements/cr_icon_button/cr_icon_button.js';
import 'chrome://resources/cr_elements/cr_search_field/cr_search_field.js';

import type {CrDialogElement} from 'chrome://resources/cr_elements/cr_dialog/cr_dialog.js';
import type {CrSearchFieldElement} from 'chrome://resources/cr_elements/cr_search_field/cr_search_field.js';
import {sendWithPromise} from 'chrome://resources/js/cr.js';
import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {loadTimeData} from '../i18n_setup.js';

import {getCss} from './orbit_shortcuts_dialog.css.js';
import {getHtml} from './orbit_shortcuts_dialog.html.js';

export interface Shortcut {
  keys: number;
  text: string;
}

export interface Command {
  name: string;
  label: string;
  changed: boolean;
  shortcuts: Shortcut[];
}

export interface Group {
  title: string;
  commands: Command[];
}

export interface Pressed extends Shortcut {
  problem: ''|'modifier'|'kept';
  owner: string;
}

const SHIFT = 0x100;
const CTRL = 0x200;
const ALT = 0x400;

/** Keys that only change others, or are no key the browser can know. */
const NOT_A_SHORTCUT: string[] = [
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Dead',
  'Meta',
  'NumLock',
  'OS',
  'Process',
  'ScrollLock',
  'Shift',
  'Unidentified',
];

/** Keeps a shortcut in one piece inside a right-to-left sentence. */
function isolated(text: string): string {
  return `\u2066${text}\u2069`;
}

export interface SettingsOrbitShortcutsDialogElement {
  $: {
    dialog: CrDialogElement,
    search: CrSearchFieldElement,
  };
}

export class SettingsOrbitShortcutsDialogElement extends CrLitElement {
  static get is() {
    return 'settings-orbit-shortcuts-dialog';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      groups_: {type: Array},
      filter_: {type: String},
      capturing_: {type: String},
      pressed_: {type: Object},
      message_: {type: String},
      resetAsked_: {type: Boolean},
      status_: {type: String},
    };
  }

  private accessor groups_: Group[] = [];
  private accessor filter_: string = '';
  /** The command that waits for keys. */
  private accessor capturing_: string = '';
  protected accessor pressed_: Pressed|null = null;
  protected accessor message_: string = '';
  private accessor resetAsked_: boolean = false;
  protected accessor status_: string = '';

  override connectedCallback() {
    super.connectedCallback();
    this.$.dialog.showModal();
    sendWithPromise<Group[]>('orbitGetShortcuts').then(groups => {
      this.groups_ = groups;
    });
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    chrome.send('orbitSuspendShortcuts', [false]);
  }

  protected shownGroups_(): Group[] {
    const filter = this.filter_.trim().toLowerCase();
    if (!filter) {
      return this.groups_;
    }
    return this.groups_
        .map(group => ({
               title: group.title,
               commands: group.commands.filter(
                   command => command.label.toLowerCase().includes(filter) ||
                       command.shortcuts.some(
                           s => s.text.toLowerCase().includes(filter))),
             }))
        .filter(group => group.commands.length > 0);
  }

  protected hasNoShortcut_(command: Command): boolean {
    return command.shortcuts.length === 0 && !this.isCapturing_(command);
  }

  protected isCapturing_(command: Command): boolean {
    return this.capturing_ === command.name;
  }

  protected showsMessage_(command: Command): boolean {
    return this.isCapturing_(command) && this.message_ !== '';
  }

  protected hasChanges_(): boolean {
    return this.groups_.some(
        group => group.commands.some(command => command.changed));
  }

  protected addLabel_(command: Command): string {
    return loadTimeData.getStringF('orbitShortcutsAdd', command.label);
  }

  protected removeLabel_(command: Command, shortcut: Shortcut): string {
    return loadTimeData.getStringF(
        'orbitShortcutsRemove', isolated(shortcut.text), command.label);
  }

  protected resetLabel_(command: Command): string {
    return loadTimeData.getStringF('orbitShortcutsReset', command.label);
  }

  protected resetAllLabel_(): string {
    return loadTimeData.getString(
        this.resetAsked_ ? 'orbitShortcutsResetAllSure' :
                           'orbitShortcutsResetAll');
  }

  protected onSearchChanged_(e: CustomEvent<string>) {
    this.filter_ = e.detail;
    this.stopCapture_();
  }

  protected onSearchKeydown_(e: KeyboardEvent) {
    if (e.key === 'Escape' && !this.$.search.getValue()) {
      this.$.dialog.close();
    }
  }

  protected async onAddClick_(e: Event) {
    this.stopCapture_();
    this.capturing_ = this.commandOf_(e);
    await this.updateComplete;
    this.focusOn_('#capture');
  }

  protected onCaptureFocus_() {
    chrome.send('orbitSuspendShortcuts', [true]);
  }

  protected onCaptureBlur_() {
    chrome.send('orbitSuspendShortcuts', [false]);
  }

  protected async onCaptureKeydown_(e: KeyboardEvent) {
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
    if (plain && e.key === 'Tab') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const command = this.capturing_;
    if (plain && !e.shiftKey && e.key === 'Escape') {
      this.stopCapture_();
      await this.focusOnAdd_(command);
      return;
    }
    if (e.repeat || e.metaKey || NOT_A_SHORTCUT.includes(e.key)) {
      return;
    }
    const keys = e.keyCode | (e.shiftKey ? SHIFT : 0) |
        (e.ctrlKey ? CTRL : 0) | (e.altKey ? ALT : 0);
    const pressed = await sendWithPromise<Pressed>('orbitDescribeKeys', keys);
    if (this.capturing_ !== command) {
      return;
    }
    this.pressed_ = pressed;
    const text = isolated(pressed.text);
    if (pressed.problem === 'modifier') {
      this.message_ = loadTimeData.getString('orbitShortcutsModifier');
    } else if (pressed.problem === 'kept') {
      this.message_ = loadTimeData.getStringF('orbitShortcutsKept', text);
    } else if (pressed.owner === this.labelOf_(command)) {
      this.stopCapture_();
      await this.focusOnAdd_(command);
    } else if (pressed.owner) {
      this.message_ =
          loadTimeData.getStringF('orbitShortcutsUsed', text, pressed.owner);
    } else {
      await this.usePressed_();
      return;
    }
    this.status_ = this.message_;
  }

  protected async onReplaceClick_() {
    await this.usePressed_();
  }

  protected async onRemoveClick_(e: Event) {
    const command = this.commandOf_(e);
    const keys = Number((e.currentTarget as HTMLElement).dataset['keys']);
    this.stopCapture_();
    await this.change_('orbitRemoveShortcut', command, keys);
    await this.focusOnAdd_(command);
  }

  protected async onResetClick_(e: Event) {
    const command = this.commandOf_(e);
    this.stopCapture_();
    await this.change_('orbitResetShortcuts', command);
    await this.focusOnAdd_(command);
  }

  protected async onResetAllClick_() {
    this.stopCapture_();
    if (!this.resetAsked_) {
      this.resetAsked_ = true;
      return;
    }
    await this.change_('orbitResetShortcuts', '');
  }

  protected onDoneClick_() {
    this.$.dialog.close();
  }

  private async usePressed_() {
    const command = this.capturing_;
    const pressed = this.pressed_;
    if (!command || !pressed) {
      return;
    }
    this.stopCapture_();
    await this.change_('orbitAddShortcut', command, pressed.keys);
    await this.focusOnAdd_(command);
  }

  private async change_(message: string, ...args: Array<string|number>) {
    this.resetAsked_ = false;
    this.groups_ = await sendWithPromise<Group[]>(message, ...args);
    this.status_ = loadTimeData.getString('orbitShortcutsSaved');
  }

  private stopCapture_() {
    this.capturing_ = '';
    this.pressed_ = null;
    this.message_ = '';
    this.status_ = '';
  }

  private commandOf_(e: Event): string {
    return (e.currentTarget as HTMLElement).dataset['command']!;
  }

  private labelOf_(name: string): string {
    return this.groups_.flatMap(group => group.commands)
               .find(command => command.name === name)
               ?.label ||
        '';
  }

  private async focusOnAdd_(command: string) {
    await this.updateComplete;
    this.focusOn_(`cr-button[data-command="${command}"]`);
  }

  private focusOn_(selector: string) {
    this.shadowRoot.querySelector<HTMLElement>(selector)?.focus();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-orbit-shortcuts-dialog': SettingsOrbitShortcutsDialogElement;
  }
}

customElements.define(
    SettingsOrbitShortcutsDialogElement.is,
    SettingsOrbitShortcutsDialogElement);
