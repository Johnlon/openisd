/** Types for windowOpen.cjs, for the unit test that checks which links reach the operating system. */
export declare function isWebPage(url: string): boolean;
export declare function windowOpenHandler(openExternal: (url: string) => unknown): (details: {url: string}) => {action: 'deny'};
