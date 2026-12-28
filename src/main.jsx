import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import V2App from './v2/V2App.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Suspense fallback={null}>
      <Routes>
        <Route path="/" element={<Navigate to="/v2" replace />} />
        <Route path="/v2" element={<V2App />} />
        <Route path="/v2/:view" element={<V2App />} />
        <Route path="*" element={<Navigate to="/v2" replace />} />
      </Routes>
    </Suspense>
  </BrowserRouter>
);
