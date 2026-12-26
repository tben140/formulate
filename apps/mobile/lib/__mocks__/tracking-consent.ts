/** Tracking consent in stories: declined, and nothing stored. */
export const TRACKING_AVAILABLE = false;
export const trackingConsent = () => "denied" as const;
export const useTrackingConsent = () => "denied" as const;
export const subscribeToTrackingConsent = () => () => {};
export const reopenTrackingChoice = () => {};
