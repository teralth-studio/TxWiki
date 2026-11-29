export const xssPayloads=[
  '<script>window.__xss=1</script>',
  '<img src=x onerror="window.__xss=1">',
  '<svg onload="window.__xss=1"><foreignObject><iframe srcdoc="<script>parent.__xss=1</script>"></iframe></foreignObject></svg>',
  '<a href="java&#x73;cript:window.__xss=1" target="_blank">Link</a>',
  '<details open ontoggle="window.__xss=1"><summary>Details</summary>Text</details>',
  '<iframe src="https://evil.invalid/" srcdoc="<img src=x onerror=parent.__xss=1>"></iframe>',
  '<div data-color="red;background:url(https://evil.invalid/x)" style="background-image:url(https://evil.invalid/x)">Text</div>',
];
export const noteSecret='INTERNAL_NOTE_ONLY_92C41';
export function roleStorageState(role:'administrator'|'writer'|'reader'){
  return{cookies:[{name:'editor-fixture-role',value:role,domain:'127.0.0.1',path:'/',expires:-1,httpOnly:false,secure:false,sameSite:'Lax' as const}],origins:[]};
}
