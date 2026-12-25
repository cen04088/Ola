// `npm run build:demo`(vite --mode demo)일 때만 true. 데모 API와 데이터는 일반 빌드에 포함되지 않는다.
export const IS_DEMO = import.meta.env.MODE === 'demo';
