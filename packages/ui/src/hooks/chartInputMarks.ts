import {ChartInputs} from '@openisd/design/fields';
import {computed} from 'vue';
import {useApp} from '../logic/app.js';
import {useFocusedProject} from '../logic/focusedProjectContext.js';

/** The boxes that carry the red dot on this screen, following the project's WinISD chart switch. A screen that edits a
 *  driver outside the project (`editsProject` false) has no switch and marks the unticked set. */
export function useChartInputMarks(editsProject = true) {
  const {appState} = useApp();
  const project = useFocusedProject();
  const winisdWay = computed(() => {
    void appState.projectChanged.value;
    return editsProject && project.value.winisdChartFromFsVasQms.value;
  });
  return {
    driverChartInputs: computed(() => ChartInputs.driver(winisdWay.value)),
    radiatorChartInputs: computed(() => ChartInputs.radiator(winisdWay.value)),
  };
}
