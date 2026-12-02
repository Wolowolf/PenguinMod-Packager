// One compression worker (section 355): several run at once, one image each.
import {loadTools} from './tools';
import {compressImage} from './encode';

let tools = null;
self.onmessage = async ({data}) => {
    const {id, base, threads, rgba, width, height, originalBytes, mips} = data;
    try {
        if (!tools) tools = loadTools(base, threads);
        const {basis, metrics} = await tools;
        const result = await compressImage(basis, metrics, rgba, width, height, originalBytes, mips);
        self.postMessage({id, result}, result.ktx2 ? [result.ktx2.buffer] : []);
    } catch (e) {
        tools = null;
        self.postMessage({id, error: String(e && e.stack || e)});
    }
};
