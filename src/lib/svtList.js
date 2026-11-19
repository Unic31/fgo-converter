import { svt5Ids } from './svtList5.js';
import { svt4Ids } from './svtList4.js';
import { dlTicketIds, luckyBagIds, destinyMaxId } from './eventList.js';

export { svt4Ids };

export const serverServantIds = {
    ...svt5Ids,
    dlTicket: dlTicketIds,
    luckyBag: luckyBagIds
};

export { destinyMaxId };

export const svtClassMap = {};
export const svtRarityMap = {};

for (const [rarity, ids] of [[5, svt5Ids], [4, svt4Ids]]) {
    for (const [classFolder, classIds] of Object.entries(ids['JP'])) {
        for (const id of classIds) {
            svtClassMap[id] = classFolder;
            svtRarityMap[id] = rarity;
        }
    }
}
