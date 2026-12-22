// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {SettingsOrbitShortcutsDialogElement} from './orbit_shortcuts_dialog.js';

export function getHtml(this: SettingsOrbitShortcutsDialogElement) {
  // clang-format off
  return html`<!--_html_template_start_-->
<cr-dialog id="dialog" close-text="$i18n{close}">
  <div id="title" slot="title">
    <span>$i18n{orbitShortcutsTitle}</span>
    <cr-search-field id="search" label="$i18n{orbitShortcutsSearch}"
        clear-label="$i18n{clearSearch}"
        @search-changed="${this.onSearchChanged_}"
        @keydown="${this.onSearchKeydown_}" autofocus>
    </cr-search-field>
  </div>
  <div id="body" slot="body">
    ${this.shownGroups_().map(item => html`
      <h2>${item.title}</h2>
      ${item.commands.map(command => html`
        <div class="command" data-command="${command.name}">
          <div class="label">${command.label}</div>
          <div class="keys">
            ${command.shortcuts.map(shortcut => html`
              <span class="shortcut">
                <bdi dir="ltr">${shortcut.text}</bdi>
                <cr-icon-button class="icon-clear"
                    data-command="${command.name}" data-keys="${shortcut.keys}"
                    title="${this.removeLabel_(command, shortcut)}"
                    aria-label="${this.removeLabel_(command, shortcut)}"
                    @click="${this.onRemoveClick_}">
                </cr-icon-button>
              </span>
            `)}
            <span class="none" ?hidden="${!this.hasNoShortcut_(command)}">
              $i18n{orbitShortcutsNone}
            </span>
            ${this.isCapturing_(command) ? html`
              <div id="capture" role="textbox" tabindex="0"
                  aria-label="${this.addLabel_(command)}"
                  @focus="${this.onCaptureFocus_}"
                  @blur="${this.onCaptureBlur_}"
                  @keydown="${this.onCaptureKeydown_}">
                ${this.pressed_ ? html`
                  <bdi dir="ltr">${this.pressed_.text}</bdi>
                ` : html`$i18n{orbitShortcutsPress}`}
              </div>
            ` : html`
              <cr-button data-command="${command.name}" data-add
                  aria-label="${this.addLabel_(command)}"
                  @click="${this.onAddClick_}">
                $i18n{add}
              </cr-button>
            `}
            <span class="place">
              <cr-icon-button class="icon-refresh"
                  data-command="${command.name}"
                  ?hidden="${!command.changed}"
                  title="${this.resetLabel_(command)}"
                  aria-label="${this.resetLabel_(command)}"
                  @click="${this.onResetClick_}">
              </cr-icon-button>
            </span>
          </div>
          ${this.showsMessage_(command) ? html`
            <div id="message">
              <span>${this.message_}</span>
              <cr-button id="replace" ?hidden="${!this.pressed_?.owner}"
                  @click="${this.onReplaceClick_}">
                $i18n{orbitShortcutsReplace}
              </cr-button>
            </div>
          ` : ''}
        </div>
      `)}
    `)}
    <div id="nothing" ?hidden="${!!this.shownGroups_().length}">
      $i18n{searchNoResults}
    </div>
  </div>
  <div slot="button-container">
    <cr-button id="resetAll" class="cancel-button"
        ?disabled="${!this.hasChanges_()}" @click="${this.onResetAllClick_}">
      ${this.resetAllLabel_()}
    </cr-button>
    <cr-button class="action-button" @click="${this.onDoneClick_}">
      $i18n{done}
    </cr-button>
  </div>
</cr-dialog>
<div id="status" role="status">${this.status_}</div>
<!--_html_template_end_-->`;
  // clang-format on
}
