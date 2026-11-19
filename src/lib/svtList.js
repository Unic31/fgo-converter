import { svt5Ids } from './svtList5.js';
import { svt4Ids } from './svtList4.js';
import { dlTicketIds, luckyBagIds, destinyMaxId } from './eventList.js';

export { svt4Ids };

// 체크리스트 '목록' 옵션 값(KR/JP/NA/svt5/luckyBag)은 저장된 설정과 호환되도록 그대로 유지한다
export const serverServantIds = {
    ...svt5Ids,
    svt5: dlTicketIds,
    luckyBag: luckyBagIds
};

export { destinyMaxId };

export const svtClassMap = {};

for (const [classFolder, ids] of Object.entries(svt5Ids['JP'])) {
    for (const id of ids) {
        svtClassMap[id] = classFolder;
    }
}
