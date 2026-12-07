import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { svt5Ids } from './src/lib/svtList5.js';
import { svt4Ids } from './src/lib/svtList4.js';

const LOG_FILE_PATH = path.resolve('./update_log.txt');
const ERROR_LOG_PATH = path.resolve('./update_errors.txt');

const RARITY_TARGETS = {
    5: { ids: svt5Ids, listPath: path.resolve('./src/lib/svtList5.js'), imageDir: 'static/images/svt5' },
    4: { ids: svt4Ids, listPath: path.resolve('./src/lib/svtList4.js'), imageDir: 'static/images/svt4' },
};

const banList = new Set([83, 149, 151, 152, 168, 240, 333]);

const classMapping = {
    saber: '01_saber',
    archer: '02_archer',
    lancer: '03_lancer',
    rider: '04_rider',
    caster: '05_caster',
    assassin: '06_assassin',
    berserker: '07_berserker',
    ruler: '08_ruler',
    avenger: '09_avenger',
    alterego: '10_alterego',
    foreigner: '11_foreigner',
    mooncancer: '12_mooncancer',
    pretender: '13_pretender',
    beast: '14_beast',
    unbeast: '15_unbeast',
};

function getTodayString() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const hours = String(today.getHours()).padStart(2, '0');
    const minutes = String(today.getMinutes()).padStart(2, '0');
    return `${year}.${month}.${day}-${hours}:${minutes}`;
}

// 목록 파일의 서버 블록 안 클래스 배열(listKey)에 새로운 번호를 안전하게 끼워넣는 함수
// 반환: { added: 추가했으면 true, message: 실패 사유(성공, 중복이면 '') }
function appendIdToFile(listPath, server, listKey, collectionNo) {
    const fileName = path.basename(listPath);

    // 파일 전체 텍스트 읽어오기
    let content = fs.readFileSync(listPath, 'utf-8');

    // 1. 정확한 서버 블록('KR: {' 또는 'JP: {')의 시작 위치 찾기
    const serverRegex = new RegExp(`(?:'|"|\\b)${server}(?:'|")?\\s*:\\s*\\{`);
    const serverMatch = content.match(serverRegex);

    if (!serverMatch) {
        return { added: false, message: `서버 블록을 ${fileName}에서 찾을 수 없습니다.` };
    }

    const serverStartIndex = serverMatch.index;

    // 2. 찾은 서버 블록 이후의 텍스트만 잘라내기 (다른 서버의 클래스명과 혼동 방지)
    const contentFromServer = content.substring(serverStartIndex);

    // 3. 잘라낸 텍스트 안에서 해당 클래스의 배열 찾기 (예: '01_saber': [2, 8, 68])
    const classRegex = new RegExp(`(?:'|"|\\b)${listKey}(?:'|")?\\s*:\\s*\\[([^\\]]*)\\]`, 'i');
    const classMatch = contentFromServer.match(classRegex);

    if (!classMatch) {
        return { added: false, message: `${fileName}에 ${listKey} 배열이 존재하지 않습니다.` };
    }

    // 매칭된 전체 문자열과, 괄호 [] 안의 숫자들 추출
    const originalArrayStr = classMatch[0]; // 예: "'01_saber': [2, 8, 68]"
    const innerNumbers = classMatch[1].trim(); // 예: "2, 8, 68"

    // 안전장치: 이미 번호가 있는지 정규식으로 한 번 더 확인 (예방 차원)
    if (new RegExp(`\\b${collectionNo}\\b`).test(innerNumbers)) return { added: false, message: '' };

    // 4. 기존 숫자들이 있으면 뒤에 쉼표(,)를 붙이고 번호 추가
    const newInner = innerNumbers.length > 0 ? `${innerNumbers}, ${collectionNo}` : `${collectionNo}`;
    const newArrayStr = originalArrayStr.replace(innerNumbers, newInner);

    // 5. 서버 블록 이후의 텍스트에서 딱 한 번만 치환(업데이트)
    const replacedContentFromServer = contentFromServer.replace(originalArrayStr, newArrayStr);

    // 6. 원본 파일 앞부분 + 업데이트된 뒷부분을 합쳐서 저장
    const finalContent = content.substring(0, serverStartIndex) + replacedContentFromServer;

    fs.writeFileSync(listPath, finalContent, 'utf-8');
    return { added: true, message: '' };
}

async function run(server) {
    let logContents = '';
    const errors = [];
    let addedCount = 0;
    let downloadedCount = 0;

    try {
        const response = await axios.get(`https://api.atlasacademy.io/export/${server}/basic_servant.json`);
        const apiServants = response.data;

        for (const servant of apiServants) {
            const target = RARITY_TARGETS[servant.rarity];
            if (!target) continue;

            const { id, collectionNo, name, face } = servant;
            if (banList.has(collectionNo)) continue;

            const className = String(servant.className || '').toLowerCase();
            const label = `★${servant.rarity} id:${id}, no: ${collectionNo}, name: ${name}, class: ${className}`;

            const serverIds = target.ids[server] || {};
            const listKey = classMapping[className];
            const hasClassArray = Boolean(listKey && serverIds[listKey]);
            // 이미 목록에 있으면 그 클래스 배열(직접 분류한 특수 클래스 포함, 예: beastEresh → 14_beast)
            const existingKey = Object.keys(serverIds).find((key) => serverIds[key].includes(collectionNo));

            // 목록에 번호 추가
            if (!existingKey) {
                if (!hasClassArray) {
                    errors.push(`[클래스 배열 없음] ${label}`);
                } else {
                    const result = appendIdToFile(target.listPath, server, listKey, collectionNo);
                    if (result.added) {
                        addedCount++;
                        logContents += `\nNEW SVT - ${label} → ${path.basename(target.listPath)} ${listKey}`;
                    } else if (result.message) {
                        errors.push(`[목록 추가 실패] ${label} - ${result.message}`);
                    }
                }
            }

            if (server !== 'JP') continue;
            const folder = existingKey || (hasClassArray ? listKey : '00_updateSvt');
            const imagePath = path.join(target.imageDir, folder, `${collectionNo}.png`);
            if (fs.existsSync(imagePath) && fs.statSync(imagePath).size > 0) continue;
            if (!face) {
                errors.push(`[이미지 URL 없음] ${label}`);
                continue;
            }
            try {
                // 다 받은 뒤에만 파일을 쓴다(실패 시 빈 파일이 남지 않도록)
                const image = await axios.get(face, { responseType: 'arraybuffer', timeout: 30000 });
                fs.mkdirSync(path.dirname(imagePath), { recursive: true });
                fs.writeFileSync(imagePath, Buffer.from(image.data));
                downloadedCount++;
                logContents += `\n서번트 이미지 저장: ${imagePath.replace(/\\/g, '/')} (${name})`;
            } catch (error) {
                errors.push(`[다운로드 실패] ${label} - ${error.message} (${face})`);
            }
        }
    } catch (error) {
        errors.push(`[목록 조회 실패] ${error.message}`);
    }

    if (addedCount > 0 || downloadedCount > 0) {
        fs.appendFileSync(
            LOG_FILE_PATH,
            `${getTodayString()} - [${server}]${logContents}\n총 목록 ${addedCount}건, 이미지 ${downloadedCount}건 업데이트 완료.\n`,
            'utf-8'
        );
    }
    if (errors.length > 0) {
        const errorContents = `${getTodayString()} - [${server}] 에러 ${errors.length}건\n${errors.join('\n')}\n`;
        fs.appendFileSync(ERROR_LOG_PATH, errorContents, 'utf-8');
        console.error(errorContents);
    }
    console.log(`[${server}] 목록 추가 ${addedCount}건, 이미지 저장 ${downloadedCount}건, 에러 ${errors.length}건`);
}

async function main() {
    await run("JP");
    await run("KR");
    await run("NA");
}
main()
