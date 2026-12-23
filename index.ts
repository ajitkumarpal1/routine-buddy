import { registerRootComponent } from 'expo';
import { AppRegistry } from 'react-native';
import App from './src/App';
import { registerCallEvents } from './src/calls';
import CallRoot from './src/CallRoot';

registerCallEvents();
AppRegistry.registerComponent('call', () => CallRoot); // CallActivity
registerRootComponent(App); // MainActivity
