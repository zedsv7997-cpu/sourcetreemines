// jsdom chưa có showModal.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
