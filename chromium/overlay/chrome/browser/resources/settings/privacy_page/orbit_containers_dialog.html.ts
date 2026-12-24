// Copyright 2026 NovaTech
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {SettingsOrbitContainersDialogElement} from './orbit_containers_dialog.js';

export function getHtml(this: SettingsOrbitContainersDialogElement) {
  // clang-format off
  return html`<!--_html_template_start_-->
<cr-dialog id="dialog" close-text="$i18n{close}">
  <div slot="title">$i18n{orbitContainersTitle}</div>
  <div id="body" slot="body">
    ${this.form_ ? html`
      <cr-input id="name" label="$i18n{orbitContainersName}"
          maxlength="24" .value="${this.form_.name}"
          @value-changed="${this.onNameValueChanged_}"
          @keydown="${this.onNameKeydown_}">
      </cr-input>
      <div id="colorLabel">$i18n{orbitContainersColor}</div>
      <div id="colors" role="radiogroup" aria-labelledby="colorLabel"
          @keydown="${this.onColorKeydown_}">
        ${this.colors_().map(item => html`
          <button class="color" role="radio" data-color="${item.color}"
              title="${this.text_(item)}" aria-label="${this.text_(item)}"
              aria-checked="${this.checked_(item)}"
              tabindex="${this.colorTabIndex_(item)}"
              @click="${this.onColorClick_}">
          </button>
        `)}
      </div>
      <cr-button id="clear" ?hidden="${this.isNew_()}"
          ?disabled="${this.clearing_}" @click="${this.onClearClick_}">
        $i18n{orbitContainersClear}
      </cr-button>
    ` : html`
      <p>$i18n{orbitContainersAbout}</p>
      <p>$i18n{orbitContainersUse}</p>
      ${this.containers_.map(item => html`
        <div class="container" data-color="${item.color}">
          ${this.isDeleting_(item) ? html`
            <span class="name" role="alert">
              ${this.deleteQuestion_(item)}
            </span>
            <cr-button id="keep" @click="${this.onKeepClick_}">
              $i18n{cancel}
            </cr-button>
            <cr-button id="deleteSure" @click="${this.onDeleteSureClick_}">
              $i18n{delete}
            </cr-button>
          ` : html`
            <span class="dot"></span>
            <span class="name">${item.name}</span>
            <cr-button class="open" data-id="${item.id}"
                aria-label="${this.openLabel_(item)}"
                @click="${this.onOpenClick_}">
              $i18n{orbitContainersOpen}
            </cr-button>
            <cr-icon-button class="icon-edit" data-id="${item.id}"
                title="${this.editLabel_(item)}"
                aria-label="${this.editLabel_(item)}"
                @click="${this.onEditClick_}">
            </cr-icon-button>
            <cr-icon-button class="icon-delete-gray" data-id="${item.id}"
                title="${this.deleteLabel_(item)}"
                aria-label="${this.deleteLabel_(item)}"
                @click="${this.onDeleteClick_}">
            </cr-icon-button>
          `}
        </div>
      `)}
      <div id="examples" ?hidden="${!this.isEmpty_()}">
        <span>$i18n{orbitContainersStart}</span>
        ${this.examples_().map(item => html`
          <cr-button class="example" data-color="${item.color}"
              data-name="${this.text_(item)}" @click="${this.onExampleClick_}">
            <span class="dot" slot="prefix-icon"></span>
            ${this.text_(item)}
          </cr-button>
        `)}
      </div>
    `}
    <div id="status" role="status">${this.status_}</div>
  </div>
  <div slot="button-container">
    ${this.form_ ? html`
      <cr-button id="cancel" class="cancel-button"
          @click="${this.onCancelClick_}">
        $i18n{cancel}
      </cr-button>
      <cr-button id="save" class="action-button"
          ?disabled="${this.cannotSave_()}" @click="${this.onSaveClick_}">
        $i18n{save}
      </cr-button>
    ` : html`
      <cr-button id="add" class="cancel-button" ?disabled="${this.isFull_()}"
          @click="${this.onAddClick_}">
        $i18n{orbitContainersAdd}
      </cr-button>
      <cr-button id="done" class="action-button" @click="${this.onDoneClick_}">
        $i18n{done}
      </cr-button>
    `}
  </div>
</cr-dialog>
<!--_html_template_end_-->`;
  // clang-format on
}
