import '@testing-library/jest-dom';
import { TextDecoder, TextEncoder } from 'util';

// React Router needs these, and the jsdom that ships with react-scripts lacks them
Object.assign(global, { TextDecoder, TextEncoder });
window.scrollTo = () => {};
