// Harness SOMENTE de teste: monta a Visão estratégica NOVA (GA-016) contra uma API simulada (ver strategic-view-new.mjs).
import React from 'react';
import {createRoot} from 'react-dom/client';
import CommerceStrategicNew from '../../src/ga/commerce-strategic-new.jsx';
createRoot(document.getElementById('root')).render(<CommerceStrategicNew/>);
