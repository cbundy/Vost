import { keepListKeys } from './lib/openListKeys';
import { start } from './startup';
import './styles.css';
import './themes/openmarket.css';
import './themes/modes.css';
import './themes/flat.css';

keepListKeys(window);
start(document.getElementById('root') as HTMLElement);
