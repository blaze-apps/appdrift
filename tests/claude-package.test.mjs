import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
const root = new URL('../',import.meta.url);
const read = file => readFileSync(new URL(file,root),'utf8');
test('Claude bundle mirrors the public workflows and uses only the hosted server',()=>{
  const dir=JSON.parse(read('.claude-plugin/marketplace.json')).plugins[0].source;
  const plugin=JSON.parse(read(dir+'/.claude-plugin/plugin.json'));
  assert.deepEqual(plugin.mcpServers,{appdrift:{type:'http',url:'https://mcp.appdrift.co/mcp'}});
  const list = path => readdirSync(new URL(path,root)).sort();
  assert.deepEqual(list(dir),['.claude-plugin','README.md','skills']);
  assert.deepEqual(list(dir+'/skills'),list('skills'));
  for(const name of list('skills')){
    const file='skills/'+name+'/SKILL.md';
    assert.equal(read(dir+'/'+file),read(file));
  }
});
