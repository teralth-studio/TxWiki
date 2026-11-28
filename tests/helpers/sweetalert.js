// Controls must work before SweetAlert's deferred didOpen hook runs.
export async function delaySweetAlertDidOpen(page) {
  await page.route('**/vendor/sweetalert/sweetalert2.all.min.js', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + `
      ;(() => {
        const fire = window.Swal.fire.bind(window.Swal);
        window.Swal.fire = options => fire({ ...options,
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
