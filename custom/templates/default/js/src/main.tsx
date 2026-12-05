import {createRoot} from 'react-dom/client';
import {Showcase} from './shared/Showcase';
import './shared/styles.css';
const node=document.getElementById('root');
const requested=new URLSearchParams(window.location.search).get('surface');
const initialSurface=requested==='profile'||requested==='settings'?requested:'wiki';
if(node) createRoot(node).render(<Showcase initialSurface={initialSurface}/>);
