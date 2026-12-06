export interface PopupToolbarSettings {
    showSearchButton: boolean;
    showCreateMeetingButton: boolean;
    showFindTimeButton: boolean;
    showRefreshButton: boolean;
    showStatsButton: boolean;
}

export const DEFAULT_POPUP_TOOLBAR: PopupToolbarSettings = {
    showSearchButton: true,
    showCreateMeetingButton: true,
    showFindTimeButton: true,
    showRefreshButton: true,
    showStatsButton: false,
};
