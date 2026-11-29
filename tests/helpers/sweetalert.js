// Controls must work before the dialog's optional post-open hook runs.
export async function delaySweetAlertDidOpen(page) {
  await page.route(/\/dialog(?:-[a-f0-9]{16})?\.js(?:\?.*)?$/, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + `
      ;(() => {
        const fire = window.TxDialog.fire.bind(window.TxDialog);
        window.TxDialog.fire = options => fire({ ...options,
          didOpen: popup => setTimeout(() => {
            if (popup.isConnected) {
              options.didOpen?.(popup);
              popup.dataset.testDidOpenSettled = 'true';
            }
          }, 750)
        });
      })();` });
  });
}
