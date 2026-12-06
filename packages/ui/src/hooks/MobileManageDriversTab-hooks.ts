import {onBeforeUnmount} from 'vue';
import {useApp} from '../logic/app.js';

/** Clear the manager's preview on exit. A wizard opened by Use owns the library from then on. */
export function useMobileManageDriversTab() {
  const {driverBrowsing, presentation} = useApp();
  onBeforeUnmount(() => {
    if (!presentation.newProjectOpen) driverBrowsing.closeLibrary();
  });
}
