import React from 'react'
import ReactDOM from 'react-dom/client'
import ClientApp from './client/ClientApp'
import Companion from './Companion'
import './styles.css'
import './companion.css'

const companion = new URLSearchParams(location.search).get('mode') === 'companion'
document.title = companion ? 'MiviPlayer · 全屏歌词' : 'MiviPlayer · Apple Music'
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{companion ? <Companion /> : <ClientApp />}</React.StrictMode>)
