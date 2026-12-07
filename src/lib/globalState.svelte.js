import { browser } from '$app/environment';

class GlobalState {
    isSideBar = $state(false);
    toggleSidebar() {
        this.isSideBar = !this.isSideBar;
    }

    language = $state('KR');
    setLanguage(newLang) {
        this.language = newLang;
        if (browser) {
            localStorage.setItem('language', newLang);
        }
    }

    isDarkMode = $state(false);
    toggleDarkMode() {
        this.isDarkMode = !this.isDarkMode;
        if (browser) {
            localStorage.setItem('theme', this.isDarkMode ? 'dark' : 'light');
            // 요소마다 따로 색이 바뀌면 속도가 엇갈리므로, 요소별 전환은 끄고 화면 전체를 한 번에 겹쳐 바꾼다
            const root = document.documentElement;
            const applyTheme = () => {
                root.classList.add('theme-switching');
                root.classList.toggle('dark', this.isDarkMode);
            };
            const restoreTransitions = () => root.classList.remove('theme-switching');

            if (document.startViewTransition) {
                document.startViewTransition(applyTheme).finished.finally(restoreTransitions);
            } else {
                // 지원하지 않는 브라우저는 즉시 전환. 새 색을 먼저 확정한 뒤 요소별 전환을 되살린다
                applyTheme();
                getComputedStyle(root).color;
                restoreTransitions();
            }
        }
    }
}

export const globalState = new GlobalState();