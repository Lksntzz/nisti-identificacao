// Harness SOMENTE de teste: monta o quadro de Importações real contra uma API simulada (ver import-status.mjs).
import React from 'react';
import {createRoot} from 'react-dom/client';
import CommerceImportStatus from '../../src/ga/commerce-import-status.jsx';
createRoot(document.getElementById('root')).render(<CommerceImportStatus/>);
