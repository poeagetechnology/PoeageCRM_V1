// Vercel Function for everything under /api. The code lives in backend/.
import { waitUntil } from '@vercel/functions'
import serverless from '../backend/dist/serverless.js'

export default (req, res) => serverless.handle(req, res, waitUntil)
